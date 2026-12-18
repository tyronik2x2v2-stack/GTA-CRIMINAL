// Процедурные 3D-модели: люди и транспорт.
import * as THREE from '../lib/three.module.min.js';
import { nameTexture } from './textures.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, ...opts }));
  return matCache.get(key);
}

const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const geoCache = {};
function cached(key, fn) { return geoCache[key] || (geoCache[key] = fn()); }

// ---------- Скины персонажей ----------
export const SKINS = [
  { id: 0, name: 'Новичок', gender: 'm', skin: '#e0b48f', hair: '#3a2a1c', shirt: '#d9d9d9', pants: '#2f3c5c', shoes: '#222' },
  { id: 1, name: 'Уличный', gender: 'm', skin: '#c99872', hair: '#111', shirt: '#b23a3a', pants: '#222', shoes: '#eee' },
  { id: 2, name: 'Деловой', gender: 'm', skin: '#e8c19e', hair: '#5a3b20', shirt: '#2b2f3a', pants: '#2b2f3a', shoes: '#111', tie: '#8b1a1a' },
  { id: 3, name: 'Спортсмен', gender: 'm', skin: '#8d5e3c', hair: '#111', shirt: '#2a7de1', pants: '#1c1c1c', shoes: '#fff' },
  { id: 4, name: 'Работяга', gender: 'm', skin: '#d9a77e', hair: '#704020', shirt: '#e08a1e', pants: '#3c4a2a', shoes: '#4a3420' },
  { id: 5, name: 'Студентка', gender: 'f', skin: '#f0c9a8', hair: '#c48a3a', shirt: '#e05a9a', pants: '#3a5aa0', shoes: '#fff' },
  { id: 6, name: 'Бизнесвумен', gender: 'f', skin: '#e3b892', hair: '#1a1a1a', shirt: '#f2f2f2', pants: '#22252e', shoes: '#111' },
  { id: 7, name: 'Модница', gender: 'f', skin: '#9c6a48', hair: '#2a1a10', shirt: '#7a3ab0', pants: '#111', shoes: '#c03030' },
  { id: 8, name: 'Байкер', gender: 'm', skin: '#d6a982', hair: '#888', shirt: '#1d1d1d', pants: '#2d3a55', shoes: '#111', beard: true },
  { id: 9, name: 'Сёрфер', gender: 'f', skin: '#d2a07a', hair: '#e8d07a', shirt: '#2ac0b0', pants: '#e0d0a0', shoes: '#c08040' },
];

// Модель человека. Возвращает объект с группой и ссылками на конечности для анимации.
export function makeHuman(skinId = 0, overrides = {}) {
  const s = { ...SKINS[skinId % SKINS.length], ...overrides };
  const g = new THREE.Group();
  const female = s.gender === 'f';

  const legGeo = cached('leg', () => { const b = box(0.22, 0.85, 0.24); b.translate(0, -0.42, 0); return b; });
  const armGeo = cached('arm', () => { const b = box(0.16, 0.72, 0.18); b.translate(0, -0.34, 0); return b; });
  const handGeo = cached('hand', () => { const b = box(0.13, 0.13, 0.13); b.translate(0, -0.74, 0); return b; });
  const shoeGeo = cached('shoe', () => { const b = box(0.23, 0.1, 0.32); b.translate(0, -0.86, 0.04); return b; });

  const hips = new THREE.Group(); hips.position.y = 0.92; g.add(hips);
  const legL = new THREE.Group(); legL.position.set(-0.13, 0, 0); hips.add(legL);
  const legR = new THREE.Group(); legR.position.set(0.13, 0, 0); hips.add(legR);
  for (const leg of [legL, legR]) {
    leg.add(new THREE.Mesh(legGeo, mat(s.pants)));
    leg.add(new THREE.Mesh(shoeGeo, mat(s.shoes)));
  }
  const torso = new THREE.Mesh(cached('torso' + female, () => box(female ? 0.48 : 0.56, 0.68, 0.3)), mat(s.shirt));
  torso.position.y = 0.36; hips.add(torso);
  if (s.tie) {
    const tie = new THREE.Mesh(cached('tie', () => box(0.08, 0.4, 0.02)), mat(s.tie));
    tie.position.set(0, 0.42, 0.16); hips.add(tie);
  }
  const shoulder = female ? 0.31 : 0.36;
  const armL = new THREE.Group(); armL.position.set(-shoulder, 0.66, 0); hips.add(armL);
  const armR = new THREE.Group(); armR.position.set(shoulder, 0.66, 0); hips.add(armR);
  for (const arm of [armL, armR]) {
    arm.add(new THREE.Mesh(armGeo, mat(s.shirt)));
    arm.add(new THREE.Mesh(handGeo, mat(s.skin)));
  }
  const neck = new THREE.Mesh(cached('neck', () => box(0.14, 0.1, 0.14)), mat(s.skin));
  neck.position.y = 0.74; hips.add(neck);
  const head = new THREE.Group(); head.position.y = 0.96; hips.add(head);
  head.add(new THREE.Mesh(cached('head', () => box(0.34, 0.36, 0.34)), mat(s.skin)));
  const hair = new THREE.Mesh(cached('hair' + female, () => {
    const b = female ? box(0.38, 0.3, 0.38) : box(0.36, 0.1, 0.36);
    b.translate(0, female ? 0.06 : 0.19, female ? -0.03 : 0);
    return b;
  }), mat(s.hair));
  head.add(hair);
  if (female) {
    const tail = new THREE.Mesh(cached('tail', () => box(0.3, 0.35, 0.1)), mat(s.hair));
    tail.position.set(0, -0.15, -0.18); head.add(tail);
  }
  if (s.beard) {
    const beard = new THREE.Mesh(cached('beard', () => box(0.3, 0.12, 0.05)), mat(s.hair));
    beard.position.set(0, -0.13, 0.17); head.add(beard);
  }
  const eyeGeo = cached('eye', () => box(0.06, 0.05, 0.02));
  for (const x of [-0.08, 0.08]) {
    const eye = new THREE.Mesh(eyeGeo, mat('#1a1a1a'));
    eye.position.set(x, 0.03, 0.175); head.add(eye);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, hips, legL, legR, armL, armR, head, torso, skin: s };
}

// Анимация ходьбы/бега/простоя
export function animateHuman(h, t, speed, state = 'walk') {
  if (state === 'sit') {
    h.legL.rotation.x = h.legR.rotation.x = -1.4;
    h.armL.rotation.x = h.armR.rotation.x = -0.5;
    h.hips.position.y = 0.55;
    return;
  }
  h.hips.position.y = 0.92;
  if (state === 'carry') {
    h.armL.rotation.x = h.armR.rotation.x = -1.3;
    h.armL.rotation.z = 0.2; h.armR.rotation.z = -0.2;
    const a = Math.sin(t * 8) * Math.min(1, speed / 3) * 0.6;
    h.legL.rotation.x = a; h.legR.rotation.x = -a;
    return;
  }
  if (state === 'mine') {
    const a = Math.sin(t * 9);
    h.armL.rotation.x = h.armR.rotation.x = -1.8 + a * 1.1;
    h.armL.rotation.z = h.armR.rotation.z = 0;
    h.legL.rotation.x = h.legR.rotation.x = 0;
    return;
  }
  if (state === 'wave') {
    h.armR.rotation.z = -2.6 + Math.sin(t * 10) * 0.3;
    h.armR.rotation.x = 0;
    return;
  }
  h.armL.rotation.z = 0.06; h.armR.rotation.z = -0.06;
  if (speed > 0.2) {
    const run = speed > 4;
    const f = run ? 11 : 7;
    const amp = run ? 0.95 : 0.6;
    const a = Math.sin(t * f) * amp;
    h.legL.rotation.x = a; h.legR.rotation.x = -a;
    h.armL.rotation.x = -a * 0.8; h.armR.rotation.x = a * 0.8;
    h.hips.position.y = 0.92 + Math.abs(Math.cos(t * f)) * (run ? 0.07 : 0.03);
  } else {
    const b = Math.sin(t * 2) * 0.03;
    h.legL.rotation.x = h.legR.rotation.x = 0;
    h.armL.rotation.x = b; h.armR.rotation.x = -b;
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

export const CAR_COLORS = ['#c0392b', '#2980b9', '#27ae60', '#f1c40f', '#ecf0f1', '#2c3e50', '#8e44ad', '#e67e22', '#7f8c8d', '#111111', '#16a085', '#d35400'];

const glassMat = new THREE.MeshLambertMaterial({ color: '#1b2633', emissive: '#0a1018' });
const headMat = new THREE.MeshLambertMaterial({ color: '#fff7d6', emissive: '#fff2b0', emissiveIntensity: 0.4 });
const tailMat = new THREE.MeshLambertMaterial({ color: '#a00', emissive: '#f00', emissiveIntensity: 0.3 });

export function makeCar(model = 'sedan', color = '#c0392b') {
  const spec = CAR_MODELS[model];
  const g = new THREE.Group();
  const body = new THREE.Group();
  g.add(body);
  const wheels = [];
  const front = [];
  const L = spec.len, W = spec.wid, H = spec.h;
  const paint = new THREE.MeshLambertMaterial({ color });
  const dark = mat('#1a1a1a');
  const wheelGeo = cached('wheel', () => { const c = new THREE.CylinderGeometry(0.36, 0.36, 0.26, 12); c.rotateZ(Math.PI / 2); return c; });
  const rimGeo = cached('rim', () => { const c = new THREE.CylinderGeometry(0.2, 0.2, 0.28, 8); c.rotateZ(Math.PI / 2); return c; });

  if (spec.kind === 'bike') {
    const frame = new THREE.Mesh(box(0.35, 0.35, 1.3), paint); frame.position.y = 0.55; body.add(frame);
    const seat = new THREE.Mesh(box(0.3, 0.12, 0.55), dark); seat.position.set(0, 0.8, -0.2); body.add(seat);
    const stem = new THREE.Mesh(box(0.08, 0.7, 0.08), mat('#888')); stem.position.set(0, 0.85, 0.6); stem.rotation.x = -0.3; body.add(stem);
    const bar = new THREE.Mesh(box(0.7, 0.06, 0.06), mat('#888')); bar.position.set(0, 1.18, 0.5); body.add(bar);
    const shield = new THREE.Mesh(box(0.45, 0.5, 0.08), paint); shield.position.set(0, 0.7, 0.55); body.add(shield);
    const lamp = new THREE.Mesh(box(0.15, 0.1, 0.05), headMat); lamp.position.set(0, 0.95, 0.62); body.add(lamp);
    for (const z of [0.62, -0.6]) {
      const w = new THREE.Group(); w.position.set(0, 0.3, z);
      const tire = new THREE.Mesh(cached('bw', () => { const c = new THREE.CylinderGeometry(0.28, 0.28, 0.14, 12); c.rotateZ(Math.PI / 2); return c; }), dark);
      w.add(tire); body.add(w); wheels.push(w);
      if (z > 0) front.push(w);
    }
    return { group: g, body, wheels, front, spec, paint };
  }

  const bodyH = spec.kind === 'van' ? 1.0 : H * 0.45;
  const base = new THREE.Mesh(box(W, bodyH, L), paint);
  base.position.y = 0.35 + bodyH / 2; body.add(base);
  if (spec.kind === 'van') {
    const cargo = new THREE.Mesh(box(W, 1.35, L * 0.68), mat('#eeeeee'));
    cargo.position.set(0, 0.35 + bodyH + 0.67, -L * 0.15); body.add(cargo);
    const cab = new THREE.Mesh(box(W * 0.96, 0.95, L * 0.28), paint);
    cab.position.set(0, 0.35 + bodyH + 0.47, L * 0.33); body.add(cab);
    const ws = new THREE.Mesh(box(W * 0.9, 0.6, 0.05), glassMat);
    ws.position.set(0, 0.35 + bodyH + 0.55, L * 0.47 + 0.01); body.add(ws);
    const stripe = new THREE.Mesh(box(W + 0.02, 0.3, L * 0.6), mat('#e67e22'));
    stripe.position.set(0, 0.35 + bodyH + 0.5, -L * 0.15); body.add(stripe);
  } else {
    const cabH = H - bodyH - 0.35;
    const cabL = spec.kind === 'car' && model === 'sport' ? L * 0.42 : L * 0.5;
    const cab = new THREE.Mesh(box(W * 0.86, cabH, cabL), glassMat);
    cab.position.set(0, 0.35 + bodyH + cabH / 2, model === 'hatch' ? -L * 0.08 : -L * 0.04); body.add(cab);
    const top = new THREE.Mesh(box(W * 0.84, 0.08, cabL * 0.85), paint);
    top.position.set(0, 0.35 + bodyH + cabH + 0.02, cab.position.z); body.add(top);
    // стойки
    for (const x of [-1, 1]) {
      const pillar = new THREE.Mesh(box(0.06, cabH, cabL * 0.2), paint);
      pillar.position.set(x * W * 0.43, cab.position.y, cab.position.z); body.add(pillar);
    }
    if (model === 'muscle') {
      for (const x of [-0.25, 0.25]) {
        const st = new THREE.Mesh(box(0.15, 0.02, L * 0.96), mat('#f5f5f5'));
        st.position.set(x, 0.35 + bodyH + 0.005, 0); body.add(st);
      }
    }
    if (model === 'sport') {
      const wing = new THREE.Mesh(box(W * 0.9, 0.06, 0.3), dark);
      wing.position.set(0, 0.35 + bodyH + 0.3, -L / 2 + 0.2); body.add(wing);
      for (const x of [-0.6, 0.6]) {
        const p = new THREE.Mesh(box(0.06, 0.3, 0.1), dark);
        p.position.set(x, 0.35 + bodyH + 0.15, -L / 2 + 0.2); body.add(p);
      }
    }
    if (spec.taxi) {
      const sign = new THREE.Mesh(box(0.6, 0.22, 0.25), new THREE.MeshLambertMaterial({ color: '#ffe680', emissive: '#ffcc00', emissiveIntensity: 0.6 }));
      sign.position.set(0, H + 0.12, cab.position.z); body.add(sign);
      const ch = new THREE.Mesh(box(W + 0.02, 0.12, L * 0.5), mat('#111'));
      ch.position.set(0, 0.35 + bodyH * 0.6, 0); body.add(ch);
    }
    if (spec.police) {
      const bar = new THREE.Group(); bar.position.set(0, H + 0.08, cab.position.z);
      const r = new THREE.Mesh(box(0.5, 0.14, 0.25), new THREE.MeshLambertMaterial({ color: '#f00', emissive: '#f00', emissiveIntensity: 0.8 }));
      const b = new THREE.Mesh(box(0.5, 0.14, 0.25), new THREE.MeshLambertMaterial({ color: '#03f', emissive: '#03f', emissiveIntensity: 0.8 }));
      r.position.x = -0.26; b.position.x = 0.26; bar.add(r, b); body.add(bar);
      const door = new THREE.Mesh(box(W + 0.02, 0.35, L * 0.4), mat('#fff'));
      door.position.set(0, 0.35 + bodyH * 0.5, 0); body.add(door);
    }
  }
  // фары
  for (const x of [-W * 0.33, W * 0.33]) {
    const hl = new THREE.Mesh(cached('hl', () => box(0.36, 0.16, 0.05)), headMat);
    hl.position.set(x, 0.35 + bodyH * 0.65, L / 2 + 0.01); body.add(hl);
    const tl = new THREE.Mesh(cached('tl', () => box(0.36, 0.14, 0.05)), tailMat);
    tl.position.set(x, 0.35 + bodyH * 0.7, -L / 2 - 0.01); body.add(tl);
  }
  const bumper = new THREE.Mesh(box(W + 0.04, 0.18, 0.12), dark);
  bumper.position.set(0, 0.42, L / 2); body.add(bumper);
  const bumper2 = bumper.clone(); bumper2.position.z = -L / 2; body.add(bumper2);
  // колёса
  const wz = L / 2 - 0.85;
  for (const [x, z] of [[-W / 2 + 0.1, wz], [W / 2 - 0.1, wz], [-W / 2 + 0.1, -wz], [W / 2 - 0.1, -wz]]) {
    const w = new THREE.Group(); w.position.set(x, 0.36, z);
    const spin = new THREE.Group(); w.add(spin);
    spin.add(new THREE.Mesh(wheelGeo, dark));
    spin.add(new THREE.Mesh(rimGeo, mat('#b8b8b8')));
    body.add(w);
    wheels.push(spin);
    if (z > 0) front.push(w);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { group: g, body, wheels, front, spec, paint };
}
