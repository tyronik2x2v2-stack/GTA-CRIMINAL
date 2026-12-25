// Езда по правилам GTA SA: машина — твёрдое тело, переворачивается в полёте и не уходит под землю; кнопки управления на месте
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../../www/lib/three.module.min.js';

const noop = () => {}, el = () => new Proxy(function () {}, { get: (t, k) => (k === 'style' ? {} : k === Symbol.toPrimitive ? () => '' : k === 'width' || k === 'height' ? 1 : el()), apply: () => el(), set: () => true });
globalThis.window ??= globalThis; globalThis.addEventListener ??= noop; globalThis.localStorage ??= { getItem: () => null, setItem: noop, removeItem: noop };
globalThis.document ??= { createElement: el, getElementById: () => el(), querySelector: () => el(), querySelectorAll: () => [], addEventListener: noop, body: el(), documentElement: el(), hidden: false };
// таймеры модулей игры не должны держать процесс проверки открытым
for (const k of ['setInterval', 'setTimeout']) { const f = globalThis[k]; globalThis[k] = (...a) => { const t = f(...a); t.unref?.(); return t; }; }
// «three» в браузере подставляет importmap (www/index.html), а в node его нет — модули, которые его так импортируют (gtasky.js, parachute.js),
// грузим через свой загрузчик (tools/three-hook.mjs)
if (!fs.existsSync(new URL('../../node_modules/three', import.meta.url))) await import('../three-register.mjs');
const { G } = await import('../../www/js/state.js');
const { Collision } = await import('../../www/js/gtasa-col.js');
const { CarBody } = await import('../../www/js/carbody.js');
const root = new URL('../../', import.meta.url);

// Площадка 160×160 м с необязательным трамплином: q — четырёхугольники
function ground(q) {
  const v = [], t = []; for (const s of q) { const k = v.length / 3; v.push(...s.flat()); t.push(k, k + 1, k + 2, k, k + 2, k + 3); }
  const nv = v.length / 3, nt = t.length / 3, buf = new ArrayBuffer(8 + nv * 12 + nt * 12 + nt);
  new Uint32Array(buf, 0, 2).set([nv, nt]); new Float32Array(buf, 8, nv * 3).set(v); new Uint32Array(buf, 8 + nv * 12, nt * 3).set(t); new Uint8Array(buf, 8 + nv * 12 + nt * 12, nt).fill(4);
  const c = new Collision('', 160, new Set(['0_0']), []); c.cells.set('0_0', c.index('0_0', buf));
  G.world = { gta: true, col: c, loaded: (x, z) => c.has(x, z), resolveY: (x, z) => c.floor(x, z) ?? 0 }; G.camera = new THREE.PerspectiveCamera(); G.camera.position.set(1e6, 0, 0); G.vehicles = [];
}
const FLAT = [[0, 0, 0], [160, 0, 0], [160, 0, 160], [0, 0, 160]];
function car(x, z, speed = 0) {
  const m = { root: new THREE.Group(), wheels: [], rollingRadius: 0.35 }, body = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.1, 4.6)); body.name = 'body'; body.position.y = 0.85; m.root.add(body);
  for (const [a, b] of [[0.8, 1.4], [-0.8, 1.4], [0.8, -1.4], [-0.8, -1.4]]) { const w = new THREE.Group(); w.name = 'wheel'; w.position.set(a, 0.35, b); m.root.add(w); m.wheels.push(w); }
  const v = { model: 'проба', m, group: new THREE.Group(), x, y: 0, z, ry: 0, speed, slx: 0, slz: 0, vy: 0, hp: 1000, lost: 0, engine: true, crashT: 0, driver: {}, passengers: new Map(),
    spec: { kind: 'car', len: 4.6, wid: 1.9, h: 1.4, maxSpeed: 55, accel: 14, brake: 22, grip0: 0.75, lock: 32, ride: [2, 0, 0, -0.1, 0.85, 0.5, 'R', 0.5, 1.4, 0.12, 0.28, -0.12, 0.5, 0.3] },
    dmg: { hand: [1500, 5, 3500], tires: [], state: 'ok', perf: () => ({ top: 1, acc: 1, steer: 1, pull: 0, flat: 0, gone: 0 }), land: noop, hit: noop, graze: noop, scrape: noop, lose: (n) => { v.lost += n; } },
    playCrashSound: noop, sync: noop, moving: () => false, fuel: 50, _sx: x, _sz: z, travel(nx, nz) { v.x = nx; v.z = nz; return false; } };
  G.player = v.driver; v.rig = new CarBody(v); return v;
}
const low = (v) => { let m = 9; for (const p of v.rig.hull) { const w = p.clone().applyQuaternion(v.rig.q); m = Math.min(m, v.y + w.y); } return m; };

test('на ровной дороге машина стоит на колёсах, едет прямо и тормозит', () => {
  ground([FLAT]); const v = car(80, 10);
  for (let i = 0; i < 60; i++) v.rig.drive(1 / 60, 0, 0, false, false);
  assert.ok(Math.abs(v.y) < 0.05, 'высота ' + v.y); assert.equal(v.rig.w.filter((w) => w.on).length, 4);
  for (let i = 0; i < 180; i++) v.rig.drive(1 / 60, 1, 0, false, false);
  assert.ok(v.speed > 18, 'скорость ' + v.speed); assert.ok(Math.abs(v.x - 80) < 0.3); assert.ok(v.rig.up > 0.99);
  for (let i = 0; i < 240; i++) v.rig.drive(1 / 60, 0, 0, true, false);
  assert.ok(Math.abs(v.speed) < 0.3, 'не остановилась: ' + v.speed);
});
test('педаль назад: на ходу тормозит, с места — задний ход', () => {
  ground([FLAT]); const v = car(80, 60, 12);
  for (let i = 0; i < 40; i++) v.rig.drive(1 / 60, -1, 0, false, false);
  assert.ok(v.speed < 6); for (let i = 0; i < 180; i++) v.rig.drive(1 / 60, -1, 0, false, false);
  assert.ok(v.speed < -4, 'заднего хода нет: ' + v.speed);
});
test('с прыжка нос опускается, а кузов не уходит под землю', () => {
  ground([FLAT, [[74, 0, 50], [86, 0, 50], [86, 4, 64], [74, 4, 64]]]); const v = car(80, 34, 26); let nose = 0, peak = 0, min = 9;
  for (let i = 0; i < 240; i++) { v.rig.drive(1 / 60, i < 50 ? 1 : 0, 0, false, false); if (v.z > 66) min = Math.min(min, low(v)); if (v.air) { peak = Math.max(peak, v.y); nose = Math.max(nose, v.pitch); } }
  assert.ok(peak > 4, 'не взлетела: ' + peak); assert.ok(nose > 0.1, 'нос не опустился: ' + nose); assert.ok(min > -0.05, 'ушла под землю на ' + -min);
});
test('наехала на трамплин одной стороной — переворачивается', () => {
  ground([FLAT, [[80, 0, 50], [86, 0, 50], [86, 3, 64], [80, 3, 64]]]); const v = car(80, 34, 25); let up = 1;
  for (let i = 0; i < 300; i++) { v.rig.drive(1 / 60, i < 50 ? 1 : 0, 0, false, false); up = Math.min(up, v.rig.up); }
  assert.ok(up < 0.2, 'не перевернулась: ' + up);
});
test('на крыше машина лежит на земле, теряет прочность, и её можно поставить на колёса', () => {
  ground([FLAT]); const v = car(80, 80); v.y = 2.2; v.roll = Math.PI; v.rig.reset(); v.driver = null;
  for (let i = 0; i < 240; i++) v.rig.drive(1 / 60, 0, 0, true, false);
  assert.ok(v.tipped); assert.ok(v.rig.up < -0.9); assert.ok(low(v) > -0.05 && low(v) < 0.1, 'крыша на высоте ' + low(v)); assert.ok(v.lost > 100, 'не горит: ' + v.lost);
  assert.notEqual(v.rig.right(), false); for (let i = 0; i < 60; i++) v.rig.drive(1 / 60, 0, 0, true, false);
  assert.ok(v.rig.up > 0.95); assert.equal(v.tipped, false);
});

test('на экране есть педали, стрелки руля, бег и выход, и все они есть в редакторе кнопок', async () => {
  const html = fs.readFileSync(new URL('www/index.html', root), 'utf8'), js = fs.readFileSync(new URL('www/js/input.js', root), 'utf8');
  const tag = (id) => (html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`)) || [''])[0];
  for (const [id, k] of [['btn-gas', 'gas'], ['btn-back', 'back'], ['btn-left', 'left'], ['btn-right', 'right'], ['btn-handbrake', 'handbrake'], ['btn-flyup', 'flyUp'], ['btn-flydown', 'flyDown']]) assert.match(tag(id), new RegExp(`data-press="${k}"`), id);
  assert.match(tag('btn-run'), /data-hold="runBtn"/); assert.match(tag('btn-exit'), /data-act="enter"/);
  for (const k of ['input.gas', 'input.back', 'input.left', 'input.right']) assert.ok(js.includes(k), k);
  for (const m of html.matchAll(/<use[^>]*href="#([\w-]+)"/g)) assert.ok(html.includes(`<symbol id="${m[1]}"`), 'нет значка ' + m[1]);
  const { LAYOUT_ITEMS } = await import('../../www/js/layout.js');
  for (const it of LAYOUT_ITEMS) assert.ok(html.includes(`id="${it.id}"`), 'в редакторе лишняя кнопка ' + it.id);
  for (const id of ['btn-gas', 'btn-back', 'btn-left', 'btn-right', 'btn-exit', 'btn-handbrake']) assert.ok(LAYOUT_ITEMS.some((it) => it.id === id), id);
});
