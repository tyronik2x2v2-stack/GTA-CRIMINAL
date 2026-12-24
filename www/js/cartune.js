// Тюнинг на модели: посадка, тонировка, диски, неон под днищем и свой номер
import * as THREE from '../lib/three.module.min.js';
import { plateTexture } from './assets.js';
import { NEON, RIMS } from './tunes.js';

let glow = null; const neonMats = new Map(), DROP = [0, 0.03, 0.06, 0.09], TINT = [0, 0.45, 0.72, 0.93];
function neonMat(c) {
  if (!glow) { const e = document.createElement('canvas'); e.width = 128; e.height = 256; const g = e.getContext('2d'); g.filter = 'blur(12px)'; g.strokeStyle = '#fff'; g.lineWidth = 20; g.strokeRect(34, 36, 60, 184); g.globalAlpha = 0.4; g.fillStyle = '#fff'; g.fillRect(34, 36, 60, 184); glow = new THREE.CanvasTexture(e); glow.colorSpace = THREE.SRGBColorSpace; }
  if (!neonMats.has(c)) neonMats.set(c, new THREE.MeshBasicMaterial({ color: c, map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  return neonMats.get(c);
}
const wheelNode = (w) => (/_spin$/.test(w.name) && w.parent ? w.parent : w);
// m — модель из makeCar, q — { tn, pl }
export function dressCar(m, q) {
  if (!m?.root || m.blank || !q) return m; const t = q.tn || {};
  if (t.h) { const d = DROP[t.h]; m.root.position.y -= d; for (const n of new Set((m.wheels || []).map(wheelNode))) n.position.y += d; } // кузов ниже, колёса на месте
  let plate = null; const glass = new Map();
  if (q.pl || t.t) m.root.traverse((o) => {
    if (!o.isMesh || Array.isArray(o.material)) return; const n = o.material?.name || '';
    if (q.pl && n === 'Plate') { plate ||= Object.assign(o.material.clone(), { map: plateTexture(q.pl) }); o.material = plate; }
    else if (t.t && /Glass/i.test(n)) { if (!glass.has(o.material)) { const g = o.material.clone(); g.color.lerp(new THREE.Color('#050507'), TINT[t.t]); g.transparent = true; g.opacity = Math.max(g.opacity, [0, 0.6, 0.8, 0.95][t.t]); glass.set(o.material, g); } o.material = glass.get(o.material); }
  });
  if (t.w) { const mats = new Map(); for (const w of m.wheels || []) w.traverse((o) => { if (!o.isMesh || Array.isArray(o.material) || !/Rim|Chrome/i.test(o.material?.name || '')) return; if (!mats.has(o.material)) { const r = o.material.clone(); r.color.set(RIMS[t.w]); r.metalness = 0.55; r.roughness = 0.3; mats.set(o.material, r); } o.material = mats.get(o.material); }); }
  if (t.n) { const b = new THREE.Box3().setFromObject(m.root), s = b.getSize(new THREE.Vector3()), p = new THREE.Mesh(new THREE.PlaneGeometry(s.x * 1.75, s.z * 1.3).rotateX(-Math.PI / 2), neonMat(NEON[t.n])); p.position.y = 0.05; p.name = 'neon'; p.renderOrder = 3; m.group.add(p); m.neon = p; }
  return m;
}
