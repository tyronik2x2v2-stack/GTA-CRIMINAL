// Процедурные 3D-модели: люди и транспорт.
import * as THREE from '../lib/three.module.min.js';
import { nameTexture } from './textures.js';
import { createCharacter, createCarModel, aimBone } from './assets.js';
import { randi, clamp } from './state.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...opts }));
  return matCache.get(key);
}


// ---------- Скины персонажей ----------
// model — базовая 3D-модель, look — цвета одежды (множители текстур) и тон кожи
export const SKINS = [
  { id: 0, name: 'Новичок', gender: 'm', model: 'man', look: { top: '#8a95a8', bottom: '#3a4660', skin: 0 } },
  { id: 1, name: 'Уличный', gender: 'm', model: 'man', look: { top: '#3a3a3e', bottom: '#5a6a80', skin: 2 } },
  { id: 2, name: 'Деловой', gender: 'm', model: 'man', look: { top: '#2b3242', bottom: '#30343c', shoes: '#3a2a20', skin: 1 } },
  { id: 3, name: 'Спортсмен', gender: 'm', model: 'man', look: { top: '#c23a3a', bottom: '#2a2a2e', skin: 3 } },
  { id: 4, name: 'Работяга', gender: 'm', model: 'man', look: { top: '#6b7a4a', bottom: '#4a4038', shoes: '#5a4030', skin: 2 } },
  { id: 5, name: 'Студентка', gender: 'f', model: 'woman', look: { top: '#ffffff' } },
  { id: 6, name: 'Бизнесвумен', gender: 'f', model: 'woman', look: { top: '#6a7a9a' } },
  { id: 7, name: 'Модница', gender: 'f', model: 'woman', look: { top: '#c48a9a' } },
  { id: 8, name: 'Байкер', gender: 'm', model: 'man', look: { top: '#1d1d1f', bottom: '#2d3a55', shoes: '#111111', skin: 1 } },
  { id: 9, name: 'Сёрфер', gender: 'f', model: 'woman', look: { top: '#9ac8c0' } },
  { id: 10, name: 'Спецназ', gender: 'm', model: 'police', look: null, hidden: true },
];

// Реалистичная палитра для NPC
const NPC_TOPS = ['#2b3242', '#5a5a5e', '#7a2a2a', '#3a4a3a', '#c8b89a', '#ffffff', '#4a5a7a', '#8a6a4a', '#1f1f22', '#6a3a4a'];
const NPC_BOTTOMS = ['#2a3448', '#3a3a3e', '#5a4a3a', '#6a7280', '#202024', '#4a4a3a'];

export function makeHuman(skinId = 0, overrides = {}) {
  const s = SKINS[skinId % SKINS.length];
  let look = s.look ? { ...s.look } : null;
  if (overrides.random && s.model === 'man') {
    look = { top: NPC_TOPS[randi(0, NPC_TOPS.length - 1)], bottom: NPC_BOTTOMS[randi(0, NPC_BOTTOMS.length - 1)], skin: randi(0, 3) };
  } else if (overrides.random && s.model === 'woman') {
    look = { top: NPC_TOPS[randi(0, NPC_TOPS.length - 1)] };
  }
  const ch = createCharacter(s.model, look);
  ch.skin = s;
  ch.state = '';
  ch.group.traverse((o) => { if (o.isMesh && /Teeth/.test(o.name)) o.visible = false; });
  return ch;
}

const _fwd = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _side = new THREE.Vector3();

// Анимация: клипы idle/walk/run + процедурные позы поверх (нести, копать, махать, сидеть)
export function animateHuman(h, dt, t, speed, state = 'walk') {
  const moving = speed > 0.2;
  if (state === 'sit') h.play('idle', 0.3, 0.5);
  else if (!moving) h.play('idle', 0.3, 1);
  else if (speed > 4 && state !== 'carry') h.play('run', 0.25, clamp(speed / 6, 0.7, 1.3));
  else h.play('walk', 0.25, clamp(speed / 1.7, 0.6, 1.5));
  h.mixer.update(dt);
  h.root.position.y = 0;
  const b = h.bones;
  if (state === 'walk' || state === 'run' || !b.RightArm) return;
  h.group.updateWorldMatrix(true, false);
  _fwd.set(0, 0, 1).transformDirection(h.group.matrixWorld);
  _side.crossVectors(_up, _fwd).normalize(); // влево
  if (state === 'carry') {
    for (const s of [1, -1]) {
      const L = s > 0;
      _d.copy(_fwd).multiplyScalar(0.8).addScaledVector(_up, -0.55).addScaledVector(_side, s * 0.15).normalize();
      aimBone(L ? b.LeftArm : b.RightArm, L ? b.LeftForeArm : b.RightForeArm, _d);
      _d.copy(_fwd).addScaledVector(_up, 0.15).addScaledVector(_side, -s * 0.45).normalize();
      aimBone(L ? b.LeftForeArm : b.RightForeArm, L ? b.LeftHand : b.RightHand, _d);
    }
  } else if (state === 'mine') {
    const a = Math.sin(t * 7);
    for (const s of [1, -1]) {
      const L = s > 0;
      _d.copy(_fwd).multiplyScalar(0.7).addScaledVector(_up, 0.2 + a * 0.75).addScaledVector(_side, s * 0.05).normalize();
      aimBone(L ? b.LeftArm : b.RightArm, L ? b.LeftForeArm : b.RightForeArm, _d);
      _d.copy(_fwd).addScaledVector(_up, a * 0.9).addScaledVector(_side, -s * 0.3).normalize();
      aimBone(L ? b.LeftForeArm : b.RightForeArm, L ? b.LeftHand : b.RightHand, _d);
    }
    _d.copy(_fwd).multiplyScalar(0.25 + a * 0.15).add(_up).normalize();
    aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, _d, 0.6);
  } else if (state === 'wave') {
    _d.copy(_up).addScaledVector(_side, -0.55).addScaledVector(_fwd, 0.2).normalize();
    aimBone(b.RightArm, b.RightForeArm, _d);
    _d.copy(_up).addScaledVector(_side, -0.15 + Math.sin(t * 9) * 0.35).addScaledVector(_fwd, 0.15).normalize();
    aimBone(b.RightForeArm, b.RightHand, _d);
  } else if (state === 'sit') {
    h.root.position.y = -0.42;
    for (const s of [1, -1]) {
      const L = s > 0;
      _d.copy(_fwd).addScaledVector(_side, s * 0.08).normalize();
      aimBone(L ? b.LeftUpLeg : b.RightUpLeg, L ? b.LeftLeg : b.RightLeg, _d);
      _d.set(0, -1, 0).addScaledVector(_fwd, 0.1).normalize();
      aimBone(L ? b.LeftLeg : b.RightLeg, L ? b.LeftFoot : b.RightFoot, _d);
    }
  }
}

// Табличка с ником над головой
export function makeNametag(name, id, color = '#ffffff', sub = '') {
  const t = nameTexture(`${name} [${id}]`, color, sub);
  const m = new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true });
  const s = new THREE.Sprite(m);
  s.scale.set(2.6, 0.65, 1);
  s.position.y = 2.35;
  s.renderOrder = 10;
  return s;
}

// ---------- Транспорт ----------
export const CAR_MODELS = {
  scooter: { name: 'Скутер «Шмель»', price: 0, maxSpeed: 16, accel: 7, kind: 'bike', len: 1.8, wid: 0.7, h: 1.1, seats: 1, tank: 15 },
  hatch:   { name: 'Хэтчбек «Город»', price: 8000, maxSpeed: 26, accel: 8, kind: 'car', len: 3.9, wid: 1.8, h: 1.45, seats: 4, tank: 45 },
  sedan:   { name: 'Седан «Комфорт»', price: 18000, maxSpeed: 31, accel: 9.5, kind: 'car', len: 4.6, wid: 1.9, h: 1.45, seats: 4, tank: 55 },
  suv:     { name: 'Внедорожник «Тайга»', price: 35000, maxSpeed: 30, accel: 9, kind: 'car', len: 4.8, wid: 2.05, h: 1.85, seats: 4, tank: 70 },
  sport:   { name: 'Спорткар «Молния»', price: 90000, maxSpeed: 44, accel: 15, kind: 'car', len: 4.4, wid: 1.95, h: 1.15, seats: 2, tank: 60 },
  muscle:  { name: 'Маслкар «Буйвол»', price: 55000, maxSpeed: 38, accel: 13, kind: 'car', len: 4.8, wid: 1.95, h: 1.3, seats: 2, tank: 65 },
  taxi:    { name: 'Такси', price: 0, maxSpeed: 30, accel: 9, kind: 'car', len: 4.6, wid: 1.9, h: 1.45, seats: 4, tank: 55, taxi: true },
  van:     { name: 'Фургон доставки', price: 0, maxSpeed: 24, accel: 6.5, kind: 'van', len: 5.4, wid: 2.1, h: 2.4, seats: 2, tank: 80 },
  police:  { name: 'Патрульная', price: 0, maxSpeed: 36, accel: 12, kind: 'car', len: 4.7, wid: 1.95, h: 1.45, seats: 4, tank: 60, police: true },
};

export const CAR_COLORS = ['#9e1b1b', '#1d4f91', '#2f5d3a', '#d4a017', '#e8e8e8', '#1c2530', '#4a2a5a', '#c25a12', '#7d8288', '#0d0d0f', '#1b6b66', '#8a8f96', '#5a1a24', '#b8b4a8'];

export function makeCar(model = 'sedan', color = '#c0392b') {
  const m = createCarModel(model, color);
  m.spec = CAR_MODELS[model];
  return m;
}
