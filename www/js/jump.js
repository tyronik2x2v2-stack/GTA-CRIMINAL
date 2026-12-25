// Прыжок как в GTA San Andreas: толчок (0,2 с, шаг вперёд), полёт с постоянной скоростью, приземление.
// С места персонаж летит туда, куда смотрит; на бегу — дальше. Скорости взяты из самой игры: 5 м/с с места, 9 м/с с разбега.
import { clamp } from './state.js';

export const LAUNCH = 0.2, LAND = 7 / 30, HARD = 14 / 30, UP = 6.07, DOWN = 20; // секунды толчка и приземлений, скорость вверх, притяжение
export const speedOf = (cur) => 5 + clamp((cur - 2.4) / 4.1, 0, 1) * 4;
export const riseAt = (t) => UP * t - (DOWN / 2) * t * t; // высота через t секунд после отрыва
const AIR = (2 * UP) / DOWN;

// p.jump: { st: 'up' | 'fly' | 'land' | 'hard', t, x, z — направление, v — скорость }
export function startJump(p, held) {
  const aim = p.anim === 'aim', x = held && p.mdx != null ? p.mdx : Math.sin(p.ry), z = held && p.mdx != null ? p.mdz : Math.cos(p.ry), cur = p.cur || 0;
  p.jump = { st: 'up', t: 0, x, z, v: aim && !held ? 0 : speedOf(cur), v0: aim && !held ? 0 : Math.max(cur, 5), aim }; p.mdx = x; p.mdz = z;
}
export function endJump(p) { if (p.jump || p.jumpY) { p.jump = null; p.jumpY = 0; p.vy = 0; } p.h.jump = ''; }

// Один кадр прыжка: горизонтальное движение. want — скорость, с которой игрок хочет идти дальше
export function stepJump(p, dt, held, want) {
  const j = p.jump; j.t += dt; let v = j.v;
  if (j.st === 'up') { v = j.v0; if (j.t >= LAUNCH) { j.st = 'fly'; j.t = 0; p.vy = UP; p.fall = 0; } }
  else if (j.st === 'land') v = held ? want : 3.9 * Math.max(0, 1 - j.t / LAND);
  else if (j.st === 'hard') v = 0;
  if ((j.st === 'land' && j.t >= LAND) || (j.st === 'hard' && j.t >= HARD)) p.jump = null;
  const run = j.st === 'land' && held, dx = run ? p.mdx : j.x, dz = run ? p.mdz : j.z;
  // короткими шагами, чтобы при редких кадрах не пролететь сквозь стену
  const D = v * dt, n = Math.max(1, Math.ceil(D / 0.3)); for (let i = 0; i < n && D > 0; i++) { const ax = p.x, az = p.z; if (p.move((dx * D) / n, (dz * D) / n) && j.st === 'fly') { const k = ((p.x - ax) * j.x + (p.z - az) * j.z) / (D / n); if (k < 0.3) j.v *= 0.5; } }
  p.cur = v; return v;
}
// После движения по высоте: приземлился или ещё летит. impact — скорость удара о землю
export function landJump(p, air, impact) {
  const j = p.jump; if (!j || j.st !== 'fly' || air || j.t < 0.05) return false;
  j.st = impact > 10 ? 'hard' : 'land'; j.t = 0; return true;
}
// Что показывает анимация: '', up, fly, fall, land, hard
export const poseOf = (p) => { const j = p.jump; if (j) return j.st === 'fly' && (p.fall || 0) > 6 ? 'fall' : j.st; return (p.fall || 0) > 3 && !p.swim ? ((p.fall || 0) > 6 ? 'fall' : 'fly') : ''; };

// ---------- прыжок другого игрока: по сети приходит только «прыгнул», дуга рисуется здесь ----------
export function netJump(r) { r.jump = { st: 'up', t: 0 }; }
export function stepNetJump(r, dt) {
  const j = r.jump; if (!j) { if (r.h.jump) r.h.jump = ''; return; } j.t += dt; if (r.vehicle) { r.jump = null; r.h.jump = ''; return; }
  if (j.st === 'up' && j.t >= LAUNCH) { j.st = 'fly'; j.t -= LAUNCH; }
  if (j.st === 'fly') { const y = riseAt(j.t); if (y > 0) r.group.position.y += y; else if (r.netAnim !== 'jump' || j.t > 6) { j.st = 'land'; j.t = 0; } }
  else if (j.st === 'land' && j.t >= LAND) r.jump = null;
  r.h.jump = !r.jump ? '' : j.st === 'fly' && j.t > AIR + 0.25 ? 'fall' : j.st; r.h.jumpT = j.t;
}
