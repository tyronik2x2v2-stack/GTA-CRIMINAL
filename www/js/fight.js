// Рукопашный бой GTA San Andreas: серии ударов, время попадания и продолжения — из data/melee.dat (кадры, 30 в секунду).
// Удар двигает самого бойца (шаг записан в клипе), поэтому тело не «уезжает» от него и не возвращается рывком.
import { G, angleLerp } from './state.js';
import { sfx } from './audio.js';
import { rootAt, clipLen, hipHeight } from './gtaanim.js';
import { netJump } from './jump.js';

const F = 1 / 30;
const mv = (clip, hit, chain, dmg, react) => ({ clip, hit: hit * F, chain: chain * F, dmg, react });
// dmg — доля от силы удара: у кулаков в GTA 6 / 9 / 15
export const MELEE = {
  fist: { idle: 'fightidle', range: 1.6, moves: [mv('fighta_1', 5, 10, 0.6, 'hita_1'), mv('fighta_2', 8, 17, 0.9, 'hita_1'), mv('fighta_3', 10, 20, 1.5, 'hit_front')], run: mv('fighta_1', 7, 10, 0.5, 'hita_1') },
  throw: { idle: 'fightidle', range: 0, moves: [mv('weapon_throw', 6, 12, 0, '')], run: mv('weapon_throw', 6, 12, 0, '') }, // снежок
  bat: { idle: 'bat_idle', range: 1.6, moves: [mv('bat_1', 11, 22, 0.9, 'hita_1'), mv('bat_2', 14, 28, 0.9, 'hita_1'), mv('bat_3', 13, 36, 1.2, 'hit_front')], run: mv('bat_1', 11, 13, 0.5, 'hita_1') },
};
const STANCE = 1.1;  // сколько стоит в боевой стойке после серии, с
const GAP = 0.72;    // ближе к сопернику боец не подходит, м

// Начать удар. o: set — 'fist' | 'bat', anim — состояние на время удара, step — номер в серии, run — бьёт на ходу (только корпус), rate — скорость, onHit(move)
export function swing(p, o = {}) {
  const S = MELEE[o.set] || MELEE.fist, i = (o.step ?? 0) % S.moves.length, m = o.run ? S.run : S.moves[i];
  if (!p.sw) p.swBack = p.anim === 'punch' || p.anim === 'baton' ? 'walk' : p.anim;
  p.sw = { S, m, i, t: 0, k: 0, len: clipLen(m.clip), rate: o.rate || 1, part: !!o.run, target: o.target || null, onHit: o.onHit };
  p.anim = o.anim || 'punch'; p.onceT = 0; p.swN = (p.swN || 0) + 1;
  if (p === G.player || G.player && Math.hypot(p.x - G.player.x, p.z - G.player.z) < 12) sfx.swing?.();
  return p.sw;
}
// Реакция на удар: шаг назад записан в самом клипе
export function react(p, clip, from) {
  if (p.vehicle || p.act || p.down > 0 || p.disposed) return;
  if (!p.sw) p.swBack = ['punch', 'baton', 'aim'].includes(p.anim) ? 'walk' : p.anim;
  p.sw = { m: { clip, hit: 9, chain: 0 }, t: 0, k: 0, len: clipLen(clip), rate: 1, react: true, from, target: null };
  p.anim = 'punch'; p.onceT = 0; p.speed = 0; p.cur = 0;
}
// Поза для сети: punch1–3 — номер удара в серии, 4 и 5 — удар на ходу (чередуются, чтобы был виден каждый)
export function netPose(p) { const s = p.sw; if (!s) return p.jump && p.anim === 'walk' && ['up', 'fly'].includes(p.jump.st) ? 'jump' : p.anim; if (s.idle || s.react || s.S === MELEE.throw) return 'walk'; return 'punch' + (s.part ? 4 + (p.swN & 1) : s.i + 1); }
export function setNetPose(r, a) {
  const was = r.netAnim; r.netAnim = a;
  const m = /^punch([1-5]?)$/.exec(a);
  if (m) { if (was !== a) { const n = +m[1] || 1; swing(r, { set: setOf(r), step: n - 1, run: n > 3 }); } return; }
  if (a === 'jump') { if (was !== a && !r.jump) netJump(r); a = 'walk'; }
  if (r.sw && a === 'walk') return; // свой удар доигрывается до конца
  r.anim = a;
}
// чем бьёт: битой, дубинкой, ножом — движения биты
export const setOf = (p) => (['bat', 'baton', 'knife', 'katana'].includes(p.h.userProp) ? 'bat' : 'fist');
// можно ли уже идти или бить дальше: до кадра продолжения боец занят ударом
export const locked = (p) => { const s = p.sw; return !!s && !s.idle && !s.part && (s.react || s.t < s.m.chain); };
export function stopFight(p, anim) { if (!p.sw) return; p.sw = null; p.h.swing = null; if (p.anim === 'punch' || p.anim === 'baton') p.anim = anim || (STAY.has(p.swBack) ? p.swBack : 'walk'); }
const STAY = new Set(['walk', 'beg', 'sit', 'phone', 'smoke', 'drink']);

export function tickFight(p, dt) {
  const s = p.sw;
  if (!s) { if (p.h.swing) p.h.swing = null; return; }
  if (p.vehicle || p.anim !== 'punch' && p.anim !== 'baton') { p.sw = null; p.h.swing = null; return; } // позу сменили: упал, арестован, сел в машину
  s.t += dt * s.rate;
  if (s.idle) {
    if (s.t >= STANCE || p.speed > 0.3) return stopFight(p);
    p.h.swing = { clip: s.S.idle, loop: true }; return;
  }
  const at = Math.min(s.t, s.len);
  if (s.react) { if (s.from && dt > 0) p.ry = angleLerp(p.ry, Math.atan2(s.from.x - p.x, s.from.z - p.z), Math.min(1, dt * 18)); }
  else if (s.target && s.t < s.m.hit && dt > 0) p.ry = angleLerp(p.ry, Math.atan2(s.target.x - p.x, s.target.z - p.z), Math.min(1, dt * 16));
  if (!s.part && p.kind !== 'remote') travel(p, s, at / s.len);
  p.h.swing = { clip: s.m.clip, at, part: s.part };
  if (!s.done && s.t >= s.m.hit) { s.done = true; s.onHit?.(s.m, s); if (p.sw !== s) return; }
  if (!s.react && s.queued && s.t >= s.m.chain) { const n = s.queued; s.queued = null; n(s.i + 1); return; }
  if (s.t >= s.len) {
    if (s.react || s.part) return stopFight(p);
    p.sw = { S: s.S, m: s.m, i: s.i, t: 0, rate: 1, idle: true }; p.h.swing = { clip: s.S.idle, loop: true };
  }
}
// Перемещение таза из клипа — это шаг бойца: проверяются стены и соперник
function travel(p, s, k) {
  const r = hipHeight(p.h) || 1, a = rootAt(s.m.clip, s.k), b = rootAt(s.m.clip, k);
  s.k = k;
  let f = (b.z - a.z) * r; const l = (b.x - a.x) * r, sn = Math.sin(p.ry), cs = Math.cos(p.ry);
  if (f > 0) for (const q of s.target ? [s.target] : G.peds || []) {
    if (q === p || q.vehicle || q.down > 0 || Math.abs((q.y || 0) - (p.y || 0)) > 1.5) continue;
    const dx = q.x - p.x, dz = q.z - p.z, ahead = dx * sn + dz * cs;
    if (ahead > 0 && Math.abs(dx * cs - dz * sn) < 0.6) f = Math.max(0, Math.min(f, ahead - GAP));
  }
  if (f || l) p.move(sn * f + cs * l, cs * f - sn * l);
}
// Достаёт ли удар: расстояние и сектор перед бойцом
export function reaches(p, q, range) {
  if (!q || q.vehicle || q.down > 0 || Math.abs((q.y || 0) - (p.y || 0)) > 1.6) return false;
  const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
  return d <= range && (d < 0.6 || (dx * Math.sin(p.ry) + dz * Math.cos(p.ry)) / d > 0.5);
}
// Удар по игроку: на месте он отшатывается, на ходу — только вздрагивает корпусом; свой начатый удар не сбивается
export function hurtBy(p, from) { if (from && !p.sw && !(p.speed > 1) && !p.fp && !(p.busy > 0) && p.anim === 'walk') react(p, 'hita_1', from); }
