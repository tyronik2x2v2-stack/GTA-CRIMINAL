// Прыжок из вертолёта или самолёта: свободное падение и парашют.
import * as THREE from 'three';
import { G, clamp } from './state.js';
import { input } from './input.js';
import { notify } from './ui.js';
import { sfx } from './audio.js';

let canopy = null;
function makeCanopy() { // купол «крыло»: девять секций, две стороны и стропы
  const g = new THREE.Group(), N = 9, W = 7.4, D = 2.7, pos = [], col = [], idx = [], c1 = new THREE.Color('#d92b34'), c2 = new THREE.Color('#f4f4f2');
  const pt = (i, k) => { const a = (i / N - 0.5) * 1.7; return [Math.sin(a) * W / 1.6, 5.6 + Math.cos(a) * 1.6, (k - 0.5) * D + 0.4]; };
  for (let i = 0; i < N; i++) { const c = i % 2 ? c2 : c1, b = pos.length / 3; for (const [q, k, d] of [[i, 0, 0], [i + 1, 0, 0], [i + 1, 1, 0], [i, 1, 0], [i + 0.5, 0.45, 0.34]]) { const p = pt(q, k); pos.push(p[0], p[1] + d, p[2]); col.push(c.r, c.g, c.b); } idx.push(b, b + 1, b + 4, b + 1, b + 2, b + 4, b + 2, b + 3, b + 4, b + 3, b, b + 4); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 })); m.castShadow = true; g.add(m);
  const l = []; for (let i = 0; i <= N; i += 1.5) for (const k of [0.05, 0.95]) l.push(...pt(i, k), i < N / 2 ? -0.22 : 0.22, 1.5, 0);
  const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(l, 3)); g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: '#e8e8e4' }))); return g;
}
export function startFall(pl, v) {
  pl.chute = { open: 0, t: 0, vx: Math.sin(v.ry) * v.speed, vz: Math.cos(v.ry) * v.speed }; pl.ry = v.ry; pl.fall = Math.max(0, -(v.vy || 0));
  notify(matchMedia?.('(pointer: coarse)').matches ? 'Прыжок! Кнопка прыжка — раскрыть парашют' : 'Прыжок! Пробел — раскрыть парашют', 'info', 3500);
}
export function endFall(pl) { if (!pl.chute) return; if (pl.chute.open) G.scene.remove(canopy); pl.chute = null; pl.h.sky = null; pl.group.rotation.x = 0; }
// Возвращает true, пока игрок в воздухе: ходьбой он не управляет
export function updateFall(pl, dt) {
  const c = pl.chute; if (!c) return false; c.t += dt;
  const floor = G.world.col.floor(pl.x, pl.z, pl.y) ?? 0, h = pl.y - Math.max(floor, G.world.col.waterY(pl.x, pl.z) ?? -1e9);
  if (pl.vehicle || G.interior || pl.swim || h < 0.3 || G.gp?.dead) { const soft = c.open > 0.6; endFall(pl); if (soft) sfx.step?.(true); return false; }
  const k = input.keys, mx = clamp(input.mx + (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0), -1, 1), my = clamp(input.my + (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0), -1, 1);
  if (!c.open && ((input.jump && c.t > 0.4) || h < 55)) { // раскрывается сам, если тянуть до последнего
    c.open = 0.01; canopy ||= makeCanopy(); G.scene.add(canopy); sfx.swing?.();
  }
  input.jump = false; if (c.open) c.open = Math.min(1, c.open + dt / 0.9);
  pl.ry -= mx * (c.open ? 1.1 : 1.6) * dt; const sp = c.open ? 8.5 + my * 4 : 12 + my * 14, e = 1 - Math.exp(-dt * (c.open ? 1.6 : 0.8));
  c.vx += (Math.sin(pl.ry) * sp - c.vx) * e; c.vz += (Math.cos(pl.ry) * sp - c.vz) * e;
  const r = G.world.collide(pl.x + c.vx * dt, pl.z + c.vz * dt, 0.4, pl.y); pl.x = r.x; pl.z = r.z;
  // мир уже прибавляет к падению ускорение; здесь — сопротивление воздуха
  const lim = c.open ? 4.6 + Math.max(0, my) * 2.4 + (1 - c.open) * 40 : 52; if (pl.fall > lim) pl.fall += (lim - pl.fall) * Math.min(1, dt * (c.open ? 3.5 : 2));
  if (h < 3 && c.open > 0.6) pl.fall = Math.min(pl.fall, 5);
  pl.speed = 0; pl.cur = 0; pl.anim = 'walk'; pl.h.sky = c.open ? (mx < -0.3 ? 'para_steerl' : mx > 0.3 ? 'para_steerr' : 'para_float') : my > 0.4 ? 'fall_skydive_accel' : 'fall_skydive'; pl.jumpY = 0; pl.vy = 0; pl.sync(dt);
  if (c.open) { const s = 0.2 + c.open * 0.8; canopy.position.copy(pl.group.position); canopy.rotation.set(my * 0.12, pl.ry, -mx * 0.22, 'YXZ'); canopy.scale.set(s * c.open ** 0.5, s, s); }
  sfx.hold?.('wind', 'rain_car', c.open ? 0.05 : 0.22, { rate: 0.5, keep: 0.3 }); return true;
}
