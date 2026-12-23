// Навесные детали машин, как в GTA San Andreas: у каждой есть целый и битый вариант и своя петля.
// У машин GTA оба варианта взяты из их моделей (узлы *_ok и *_dam, набор «kit» в GLB).
import * as THREE from '../lib/three.module.min.js';
import { ensureDoors } from './cardoors.js';

export const PANELS = ['hood', 'trunk', 'bump_F', 'bump_R', 'screen', 'door_L', 'door_R', 'door_RL', 'door_RR'];
export const LAMPS = ['lamp_FL', 'lamp_FR', 'lamp_RL', 'lamp_RR'];

// Деталь: pivot — петля в осях машины, ok/dam — что показывать; d мятая, o болтается, g оторвана
function panel(key, pivot, ok, dam) {
  const p = { key, pivot, ok, dam, d: 0, o: 0, g: 0, a: 0, w: 0, tear: 0, axis: null, sgn: 1, max: 0, min: 0 };
  pivot.updateMatrixWorld(true);
  const inv = pivot.matrixWorld.clone().invert(), box = new THREE.Box3(), b = new THREE.Box3(), M = new THREE.Matrix4();
  for (const o of ok.length ? ok : dam) o.traverse((m) => { if (m.isMesh) { m.geometry.boundingBox || m.geometry.computeBoundingBox(); box.union(b.copy(m.geometry.boundingBox).applyMatrix4(M.multiplyMatrices(inv, m.matrixWorld))); } });
  p.box = box; p.c = box.getCenter(new THREE.Vector3());
  const c = p.c;
  if (/^door/.test(key)) {
    // боковая дверь открывается наружу, задние створки фургона — назад
    const side = Math.abs(c.z) > Math.abs(c.x);
    p.axis = 'y'; p.sgn = side ? Math.sign(pivot.position.x * c.z) || 1 : Math.sign(c.x) || 1; p.max = 1.2;
  } else if (key === 'hood') { p.axis = 'x'; p.sgn = -1; p.max = 1.2; p.min = 0.06; }
  else if (key === 'trunk') { // крышка вверх или откидной борт вниз
    const tail = c.y > Math.abs(c.z); p.axis = 'x'; p.sgn = tail ? -1 : 1; p.max = tail ? 1.55 : 1.1; p.min = 0.05;
  } else if (/^bump/.test(key)) { p.axis = 'z'; p.sgn = c.x > 0 ? -1 : 1; p.max = 0.26; }
  return p;
}

// → { whole, kit, panels, lamps } или null: whole — целый кузов, kit — он же из отдельных деталей
export function buildParts(v) {
  if (v.spec.kind === 'bike') return null;
  const doors = ensureDoors(v), was = doors && [1, -1].map((s) => doors[s].rotation.y);
  if (doors) for (const s of [1, -1]) doors[s].rotation.y = 0;
  try { return ownParts(v, doors); }
  finally { if (doors) [1, -1].forEach((s, i) => { doors[s].rotation.y = was[i]; }); }
}

function ownParts(v, doors) {
  const root = v.m.root, src = root.getObjectByName('kit'), body = root.getObjectByName('body');
  if (!src || !body) return null;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), panels = {}, lamps = {}, hang = new THREE.Group();
  hang.visible = false; root.add(hang);
  for (const g of [...src.children]) {
    if (/^lamp_/.test(g.name)) { lamps[g.name] = g; continue; }
    if (!/^P_/.test(g.name)) continue;
    const key = g.name.slice(2), M = inv.clone().multiply(g.matrixWorld), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const door = key === 'door_L' ? doors?.[1] : key === 'door_R' ? doors?.[-1] : null;
    const pivot = door || new THREE.Group(), at = new THREE.Vector3();
    M.decompose(at, q, s);
    const ok = door ? [...door.children] : [], dam = [];
    for (const o of [...g.children]) { o.quaternion.copy(q); o.scale.copy(s); pivot.add(o); (/_dam$/.test(o.name) ? dam : ok).push(o); o.visible = !/_dam$/.test(o.name); }
    if (!door) { pivot.position.copy(at); hang.add(pivot); }
    panels[key] = panel(key, pivot, ok, dam);
  }
  return { whole: [body], kit: [src, hang], panels, lamps };
}
