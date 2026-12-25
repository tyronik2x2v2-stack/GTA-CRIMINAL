// Прыжок: с места летит вперёд, с разбега дальше, стена останавливает, с крыши — обычное падение
import test from 'node:test';
import assert from 'node:assert/strict';
import { startJump, stepJump, landJump, poseOf, riseAt, netJump, stepNetJump, UP, DOWN, LAUNCH } from '../../www/js/jump.js';

const body = (o = {}) => ({ x: 0, z: 0, ry: Math.PI / 2, anim: 'walk', cur: 0, jumpY: 0, vy: 0, h: {}, move(dx, dz) { const x = this.x + dx; this.x = Math.min(x, this.wall ?? 1e9); this.z += dz; return x > this.x; }, ...o });
// тот же порядок, что в player.js: движение, потом высота
const run = (p, { held = false, want = 0, fps = 60 } = {}) => { const poses = [], dt = 1 / fps; let top = 0, t = 0; startJump(p, held); while (p.jump && t < 5) { stepJump(p, dt, held, want); const air = p.jumpY > 0; p.vy -= DOWN * dt; p.jumpY = Math.max(0, p.jumpY + p.vy * dt); const hit = air ? -p.vy : 0; if (p.jumpY === 0) p.vy = 0; landJump(p, p.jumpY > 0, hit); const q = poseOf(p); if (q && poses.at(-1) !== q) poses.push(q); top = Math.max(top, p.jumpY); t += dt; } return { poses, top, t }; };

test('с места: приседает, летит вперёд 3–5 метров, приземляется', () => { for (const fps of [20, 30, 60, 144]) { const p = body(), r = run(p, { fps }); assert.deepEqual(r.poses, ['up', 'fly', 'land'], fps); assert.ok(p.x > 3.6 && p.x < 5.4, `${fps}: ${p.x}`); assert.ok(Math.abs(p.z) < 1e-6); assert.ok(r.top > 0.7 && r.top < 1.1, `${fps}: ${r.top}`); assert.ok(r.t < 1.3); } });
test('с разбега дальше, чем с места', () => { const a = body(), b = body({ cur: 6.5, mdx: 1, mdz: 0 }); run(a); run(b, { held: true, want: 6.5 }); assert.ok(b.x > a.x + 2.5, `${a.x} ${b.x}`); assert.ok(b.x < 10); });
test('стена не пропускает, прицеленный без движения прыгает на месте', () => { const p = body({ wall: 1.5 }); run(p, { fps: 10 }); assert.equal(p.x, 1.5); const a = body({ anim: 'aim' }); a.ry = 0; run(a); assert.ok(Math.abs(a.x) + Math.abs(a.z) < 1); });
test('прыжок другого игрока рисуется дугой и заканчивается', () => { const r = { h: {}, group: { position: { y: 0 } }, netAnim: 'jump' }; netJump(r); let top = 0, n = 0; const seen = new Set(); while (r.jump && n++ < 400) { r.group.position.y = 0; if (n > 40) r.netAnim = 'walk'; stepNetJump(r, 1 / 60); seen.add(r.h.jump); top = Math.max(top, r.group.position.y); } assert.ok(Math.abs(top - (UP * UP) / (2 * DOWN)) < 0.02); assert.deepEqual([...seen], ['up', 'fly', 'land', '']); assert.ok(riseAt(LAUNCH) > 0); });
