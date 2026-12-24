// Анимации GTA San Andreas: загрузка, наложение на скелеты игры и выбор движения по состоянию персонажа.
// Данные лежат в assets/gta/anims.json. Других движений у игры нет.
import * as THREE from '../lib/three.module.min.js';
import { gtaJson } from './gtafiles.js';
import { GameError } from './errors.js';

const LOWER = new Set(['Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']);
const baseName = (n) => n.replace(/^mixamorig/, '');
let DATA = null, loading = null;
const rigs = new Map(); // тип персонажа → данные для переноса и готовые клипы

const b64 = (s) => { const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return new Int16Array(u.buffer); };
export const gtaReady = () => !!DATA;
export const hasClip = (n) => !!DATA?.clips[n];
export const clipLen = (n) => DATA?.clips[n]?.d || 1;
export function loadGtaAnims() {
  return (loading ??= gtaJson('anims.json').then((j) => {
    if (j?.v !== 1 || !j.clips) throw new GameError('data', 'assets/gta/anims.json');
    for (const c of Object.values(j.clips)) { c.q = b64(c.q); c.p = b64(c.p); }
    j.at = Object.fromEntries(j.bones.map((b, i) => [b, i]));
    DATA = j;
  }).catch((e) => { loading = null; throw e; }));
}
export function setRig(type, rig) { rigs.set(type, { ...rig, clips: new Map() }); }

export function dropRig(type) { rigs.delete(type); }

const qA = new THREE.Quaternion(), qB = new THREE.Quaternion();
function delta(c, f, bone, out) {
  const i = (f * DATA.bones.length + DATA.at[bone]) * 4, q = c.q;
  return out.set(q[i] / 32767, q[i + 1] / 32767, q[i + 2] / 32767, q[i + 3] / 32767).normalize();
}
// Какие повороты GTA ведут кость игры
function driver(n) {
  if (n in DATA.at) return [n];
  if (n === 'Spine2') return ['Spine1'];
  const m = n.match(/^(Left|Right)Hand(Index|Middle|Ring|Pinky)([123])$/);
  if (m) return [m[1] + (m[3] === '1' ? 'Finger' : 'Finger2')];
  return null;
}
// Положение таза клипа относительно начала: [влево, вверх, вперёд] в метрах GTA
const TRAVEL = /^(walk|run|sprint|woman_(walk|run)|gunmove|guncrouch|swim|jump|fall_land|ko_shot_front)/;
// шаг в ударе и отшатывание делает сам персонаж (fight.js), таз в клипе остаётся над ним
const STEP = /^(fighta_\d|bat_\d|hita_|hit_front)/;
export function rootAt(name, k, out = new THREE.Vector3()) {
  const c = DATA?.clips[name];
  if (!c) return out.set(0, 0, 0);
  const x = Math.min(1, Math.max(0, k)) * (c.n - 1), f = Math.min(c.n - 1, Math.floor(x)), g = Math.min(c.n - 1, f + 1), t = x - f, p = c.p;
  return out.set(...[0, 1, 2].map((i) => (p[f * 3 + i] + (p[g * 3 + i] - p[f * 3 + i]) * t) / 4096));
}

function makeClip(rig, key) {
  const [name, part] = key.split('|'), c = DATA.clips[name];
  if (!c) return null;
  const T = new Float32Array(c.n), W = new Map(), tracks = [], { R, Rinv, tRef, order, rest, hips, hipsWorld, ratio, parentQ, toLocal } = rig;
  for (let f = 0; f < c.n; f++) T[f] = c.n > 1 ? (f * c.d) / (c.n - 1) : 0;
  const mid = c.n >> 1;
  for (const o of order) {
    const n = baseName(o.name), dr = tRef[n] && driver(n), w = [], L = new Float32Array(c.n * 4), P = W.get(o.parent);
    for (let f = 0; f < c.n; f++) {
      const pw = P ? P[f] : parentQ;
      let q;
      if (dr) {
        delta(c, f, dr[0], qA);
        if (n === 'Spine1') qA.slerp(delta(c, f, 'Spine', qB), 0.5);
        q = new THREE.Quaternion().copy(R).multiply(qA).multiply(Rinv).multiply(tRef[n]);
      } else q = pw.clone().multiply(rest.get(o));
      w.push(q);
      qA.copy(pw).invert().multiply(q).toArray(L, f * 4);
      if (f) { let d = 0; for (let k = 0; k < 4; k++) d += L[f * 4 + k] * L[f * 4 - 4 + k]; if (d < 0) for (let k = 0; k < 4; k++) L[f * 4 + k] *= -1; }
    }
    W.set(o, w);
    const low = LOWER.has(n);
    if ((part === 'lo' && !low) || (part === 'up' && low)) continue;
    // пальцы и не описанные кости не двигаются: одного кадра достаточно
    const still = !(n in DATA.at) && n !== 'Spine2';
    tracks.push(still ? new THREE.QuaternionKeyframeTrack(o.name + '.quaternion', [0], L.slice(mid * 4, mid * 4 + 4)) : new THREE.QuaternionKeyframeTrack(o.name + '.quaternion', T, L));
  }
  if (part !== 'up') {
    const p = new Float32Array(c.n * 3), v = new THREE.Vector3(), a = rootAt(name, 0), b = rootAt(name, 1), travel = TRAVEL.test(name), step = STEP.test(name);
    for (let f = 0; f < c.n; f++) {
      const k = c.n > 1 ? f / (c.n - 1) : 0;
      rootAt(name, k, v);
      if (travel) { v.z -= a.z + (b.z - a.z) * k; v.x -= a.x + (b.x - a.x) * k; if (/^jump/.test(name)) { v.x = v.z = 0; } }
      else if (step) v.x = v.z = 0;
      v.multiplyScalar(ratio).applyQuaternion(R).add(hipsWorld);
      toLocal(v).toArray(p, f * 3);
    }
    tracks.push(new THREE.VectorKeyframeTrack(hips.name + '.position', T, p));
  }
  return new THREE.AnimationClip(key, c.d, tracks);
}
function action(h, key) {
  const rig = rigs.get(h.rigKey);
  if (!rig) return null;
  h.gta ??= new Map();
  if (h.gta.has(key)) return h.gta.get(key);
  if (!rig.clips.has(key)) rig.clips.set(key, makeClip(rig, key));
  const clip = rig.clips.get(key), a = clip ? h.mixer.clipAction(clip) : null;
  h.gta.set(key, a);
  return a;
}

// Слой анимации: 'base' — всё тело или ноги, 'top' — корпус и руки
const CYCLE = /^(walk|run|sprint|woman_(walk|run))/;
function layer(h, slot, key, { fade = 0.2, rate = 1, once = false, at = null, restart = false } = {}) {
  h.lay ??= {};
  const old = h.lay[slot];
  if (!key) { if (old) { old.a.fadeOut(fade); h.lay[slot] = null; } return null; }
  if (old?.key !== key) {
    const a = action(h, key);
    if (!a) return null;
    if (!h.lay.any) { h.mixer.stopAllAction(); h.lay.any = true; fade = 0; }
    const was = old && CYCLE.test(old.key) && CYCLE.test(key) ? old.a.time / old.a.getClip().duration : 0;
    a.reset().setEffectiveWeight(1);
    a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    if (fade > 0) a.fadeIn(fade);
    a.play();
    a.time = was * a.getClip().duration;
    if (old) old.a.fadeOut(fade);
    h.lay[slot] = { key, a };
  } else if (restart) h.lay[slot].a.reset().setEffectiveWeight(1).play();
  const a = h.lay[slot].a;
  a.timeScale = at == null ? rate : 0;
  if (at != null) a.time = Math.min(a.getClip().duration - 1e-4, Math.max(0, at));
  return a;
}

// Оружие: клип выстрела, начало и конец цикла в секундах (weapon.dat), клип перезарядки
const GUN = {
  pistol: ['colt45_fire_2hands', 6 / 30, 15 / 30, 'colt45_reload'], taser: ['colt45_fire_2hands', 6 / 30, 15 / 30, 'colt45_reload'],
  smg: ['uzi_fire', 6 / 30, 9 / 30, 'uzi_reload'], rifle: ['rifle_fire', 6 / 30, 10 / 30, 'rifle_load'], shotgun: ['shotgun_fire', 6 / 30, 38 / 30, 'buddy_reload'],
  grenade: ['weapon_throw', 5 / 30, 24 / 30, 'colt45_reload'], molotov: ['weapon_throw', 5 / 30, 24 / 30, 'colt45_reload'],
  rpg: ['rocketfire', 6 / 30, 20 / 30, 'rifle_load'], sniper: ['weapon_sniper', 6 / 30, 30 / 30, 'rifle_load'],
};
const LONG = new Set(['rifle', 'shotgun']);
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const IDLE_ARMED = { rifle: 'idle_armed', shotgun: 'idle_armed', smg: 'idle_armed' };

// Подобрать движение. → { done: поза полностью готова, armed: оружие ведёт кисть }
export function gtaAnimate(h, dt, t, speed, state) {
  if (!DATA || !rigs.has(h.rigKey)) return null;
  const woman = h.woman, moving = speed > (h.walking ? 0.12 : 0.24), armedLong = LONG.has(h.propName);
  h.walking = moving;
  h.running = speed > (h.running ? 3.65 : 4.15);
  h.sprint = speed > (h.sprint ? 5.7 : 6.05);
  const player = h.isPlayer;
  const walk = woman ? 'woman_walknorm' : armedLong ? 'walk_armed' : player ? 'walk_player' : h.gait || 'walk_civi';
  const run = woman ? 'woman_run' : armedLong ? 'run_armed' : player ? 'run_player' : 'run_civi';
  const idle = woman ? 'woman_idlestance' : IDLE_ARMED[h.propName] || 'idle_stance';
  const paced = (key, max = 1.6) => ({ rate: clamp(speed / pace(key), 0.55, max) });
  const move = (cut = '') => {
    if (!moving) return layer(h, 'base', idle + cut, { fade: 0.25, rate: 1 });
    const key = !h.running ? walk : h.sprint && !armedLong ? 'sprint_civi' : run;
    return layer(h, 'base', key + cut, { fade: 0.2, ...paced(key) });
  };
  const only = (key, o) => { layer(h, 'top', null, { fade: o?.fade ?? 0.2 }); return layer(h, 'base', key, o); };
  const seq = h.clip; // клип, которым управляет сценарий (посадка в машину и т. п.)
  let res = { done: true, armed: true };
  if (seq && h.clipT !== undefined) only(seq, { fade: h.clipFade ?? 0.12, once: true, at: h.clipT });
  else switch (state) {
    case 'drive': only(h.pose || 'car_sit', { fade: 0.18, once: /^drive_/.test(h.pose || '') }); break;
    case 'aim': {
      const g = GUN[h.gunSkin?.[1]] || GUN[h.weapon] || GUN.pistol, rp = h.reloadP ?? -1;
      // ноги: стойка или шаг боком относительно направления прицела
      const f = h.moveF ?? (moving ? speed : 0), s = h.moveS ?? 0, go = Math.hypot(f, s) > 0.25;
      const key = !go ? 'gun_stand' : Math.abs(f) >= Math.abs(s) ? (f > 0 ? 'gunmove_fwd' : 'gunmove_bwd') : s > 0 ? 'gunmove_l' : 'gunmove_r';
      layer(h, 'base', key + '|lo', { fade: 0.18, rate: go ? clamp(Math.hypot(f, s) / pace(key), 0.6, 1.8) : 1 });
      if (rp >= 0) layer(h, 'top', g[3] + '|up', { fade: 0.12, once: true, at: rp * clipLen(g[3]) });
      else {
        const shot = (h.recoil || 0) > (h.wasRecoil || 0) + 0.2;
        h.gunT = h.lay?.top?.key !== g[0] + '|up' ? 0 : h.gunT + dt;
        if (shot) { h.gunT = Math.max(g[1], 0.001); h.fired = true; }
        else if (h.fired) { if (h.gunT >= g[2]) { h.fired = false; h.gunT = g[1]; } } else h.gunT = Math.min(h.gunT, g[1]);
        layer(h, 'top', g[0] + '|up', { fade: 0.12, once: true, at: h.gunT });
      }
      h.wasRecoil = h.recoil || 0;
      break;
    }
    case 'punch': case 'baton': {
      const w = h.swing; // какой удар и на каком он кадре — ведёт fight.js
      if (!w) { layer(h, 'top', null); move(); }
      else if (w.part) { move('|lo'); layer(h, 'top', w.clip + '|up', { fade: 0.07, once: true, at: w.at }); }
      else { layer(h, 'top', null, { fade: 0.1 }); layer(h, 'base', w.clip, w.loop ? { fade: 0.2 } : { fade: 0.07, once: true, at: w.at }); }
      break;
    }
    case 'handsup': only('handsup', { fade: 0.2, once: true }); break;
    case 'tired': only('idle_tired', { fade: 0.3 }); break;
    case 'lie':
      if (h.lay?.base?.key === 'ko_shot_front' && h.lay.base.a.time < 0.6) h.fellAt = t;
      only('ko_shot_front', { fade: 0.1, once: true });
      break;
    case 'getup': only('getup_front', { fade: 0.15, once: true, at: (h.upP ?? 1) * clipLen('getup_front') }); break;
    case 'phone': move('|lo'); layer(h, 'top', 'phone_talk|up', { fade: 0.25 }); break;
    case 'ride': only(h.pose || 'bikes_ride', { fade: 0.15 }); break;
    case 'swim': only(moving ? 'swim_crawl' : 'swim_tread', { fade: 0.25, rate: moving ? clamp(speed / 2, 0.7, 1.4) : 1 }); break;
    case 'carry': move('|lo'); layer(h, 'top', 'crry_prtial|up', { fade: 0.2 }); break;
    case 'walk': case '':
      layer(h, 'top', null);
      if (h.sky && DATA.clips[h.sky]) { layer(h, 'base', h.sky, { fade: 0.25 }); break; }
      switch (h.jump) { // шаг прыжка ведёт jump.js
        case 'up': layer(h, 'base', 'jump_launch', { fade: 0.06, once: true, at: h.jumpT }); break;
        case 'fly': layer(h, 'base', 'jump_glide', { fade: 0.1, once: true }); break;
        case 'fall': layer(h, 'base', 'fall_fall', { fade: 0.3 }); break;
        case 'land': layer(h, 'base', 'jump_land', { fade: 0.06, once: true, at: h.jumpT }); break;
        case 'hard': layer(h, 'base', 'fall_land', { fade: 0.05, once: true, at: h.jumpT }); break;
        default: move();
      }
      break;
    default: layer(h, 'top', null); move(); res = { done: false, armed: false };
  }
  // mixer не переписывает кость, если её поворот в клипе не изменился: возвращаем позу клипа,
  // иначе наклон прицела и поворот головы накапливались бы каждый кадр
  const B = (h.clipBones ??= Object.values(h.bones).filter((o) => o?.isBone).map((o) => [o, null]));
  for (const b of B) if (b[1]) b[0].quaternion.copy(b[1]);
  h.mixer.update(dt);
  for (const b of B) b[1] = (b[1] || new THREE.Quaternion()).copy(b[0].quaternion);
  return res;
}
const paces = {};
function pace(key) {
  return (paces[key] ??= (() => { const d = rootAt(key, 1).sub(rootAt(key, 0)); return Math.max(0.6, Math.hypot(d.x, d.z) / clipLen(key)); })());
}

// Как оружие лежит в кисти: снимается один раз с позы прицеливания и дальше ведётся рукой
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
export function gripQuat(h) {
  const rig = rigs.get(h.rigKey);
  if (rig.grip) return rig.grip;
  const out = {};
  for (const [k, clip] of [['short', 'colt45_fire_2hands'], ['long', 'rifle_fire']]) {
    const c = DATA.clips[clip], f = Math.min(c.n - 1, Math.round((0.2 / c.d) * (c.n - 1)));
    // поворот кисти в мире персонажа (лицом в +Z)
    const q = new THREE.Quaternion().copy(rig.R).multiply(delta(c, f, 'RightHand', qA)).multiply(rig.Rinv).multiply(rig.tRef.RightHand);
    out[k] = q.premultiply(rig.face).invert();
  }
  return (rig.grip = out);
}
export function holdProp(h, hand) {
  const g = gripQuat(h)[LONG.has(h.propName) || h.propName === 'smg' ? 'long' : 'short'];
  hand.updateWorldMatrix(true, false);
  hand.matrixWorld.decompose(_p, _q, _s);
  _m.copy(h.group.matrixWorld).invert();
  h.prop.position.copy(_p).applyMatrix4(_m);
  h.group.getWorldQuaternion(qB).invert();
  h.prop.quaternion.copy(qB).multiply(_q).multiply(g);
}
// Высота таза в стойке у этого персонажа (м); 0 — скелет не подготовлен
export const hipHeight = (h) => rigs.get(h.rigKey)?.hipsWorld.y || 0;
