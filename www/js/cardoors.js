// Открывающиеся двери машин GTA: готовые детали модели вешаются на петли.
import * as THREE from '../lib/three.module.min.js';

export const OPEN = 1.12; // угол полностью открытой двери

// Двери — отдельные детали модели: остаётся перевесить их на петли в осях машины. Вызывается при посадке и при первой аварии.
export function ensureDoors(v) {
  if (v.doors !== undefined) return v.doors;
  if (v.m.blank) return null; // модель ещё читается
  v.doors = null;
  const root = v.m.root, L = root.getObjectByName('door_L'), R = root.getObjectByName('door_R');
  if (!L || !R) return null;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), doors = {};
  for (const [s, o] of [[1, L], [-1, R]]) {
    const M = inv.clone().multiply(o.matrixWorld), pivot = new THREE.Group();
    pivot.name = s > 0 ? 'hinge_L' : 'hinge_R';
    pivot.userData = { door: true, open: 0, s };
    M.decompose(pivot.position, o.quaternion, o.scale);
    o.position.set(0, 0, 0);
    pivot.add(o); root.add(pivot);
    doors[s] = pivot;
  }
  v.doors = doors;
  return doors;
}

export function setDoor(v, s, k) {
  const p = v.doors?.[s];
  if (!p) return;
  p.userData.open = k;
  p.userData.hold = performance.now(); // дверь в руках у человека — сама не качается
  p.rotation.y = -s * OPEN * k;
}

// Где сидит человек: таз в координатах машины. seat: 0 водитель, 1 рядом, 2–3 сзади
export function seatOf(v, seat = 0) {
  const own = v.m.seat;
  if (v.spec.kind === 'bike') return { x: own?.x || 0, y: own?.y ?? 0.9, z: (own?.z ?? -0.2) - (seat ? 0.35 : 0) };
  if (seat > 1 && v.m.back) return { ...v.m.back, x: seat === 3 ? -v.m.back.x : v.m.back.x };
  const [x, y, z] = own ? [own.x, own.y, own.z ?? 0] : [0.38, 0.52, 0];
  return { x: seat === 1 || seat === 3 ? -x : x, y, z: z - (seat > 1 ? 0.85 : 0) };
}
