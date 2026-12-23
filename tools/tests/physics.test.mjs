// Разрушения по правилам GTA SA: список предметов улицы, масса машин и поведение отлетевших тел
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as THREE from '../../www/lib/three.module.min.js';
import { FLEET } from '../../www/js/fleet.js';
import { G } from '../../www/js/state.js';
import { Body, STEP, boxPoints, addBody, updateBodies, bodies } from '../../www/js/rigid.js';
import { Collision } from '../../www/js/gtasa-col.js';

const root = new URL('../../', import.meta.url), D = JSON.parse(fs.readFileSync(new URL('www/assets/breakables.json', root)));

test('у каждой машины есть масса и момент инерции из handling.cfg', () => {
  for (const [k, r] of Object.entries(FLEET)) { assert.ok(r[7] > 0, k); assert.ok(r[21] > 0, k); }
});
test('список разрушаемых предметов цел и собран для выложенной карты', () => {
  assert.equal(D.v, 1); assert.equal(D.pack.length, 2);
  let n = 0;
  for (const l of Object.values(D.cells)) for (const o of l) {
    n++; assert.ok(D.models[o[0]]); assert.equal(o.length, 10); assert.ok(o[8].length > 0 && o[8].length % 3 === 0); assert.equal(o[9].length % 3, 0);
    assert.ok(Math.abs(Math.hypot(o[4], o[5], o[6], o[7]) - 1) < 0.01);
  }
  assert.ok(n > 14000); assert.ok(D.models.every((m) => m.m > 0 && m.tm > 0 && m.box.length === 6));
  assert.ok(D.models.find((m) => m.n === 'lamppost3').up === 240);
});
test('оторванная деталь падает, ложится плашмя и замирает', () => {
  G.world = { groundY: () => 0 }; G.vehicles = [];
  const o = new THREE.Object3D(); o.position.set(0, 3, 0); o.rotation.set(0.3, 0.2, 1.3);
  const b = addBody(new Body(o, { m: 10, tm: 25, pts: boxPoints(new THREE.Vector3(-0.5, -0.03, -0.6), new THREE.Vector3(0.5, 0.03, 0.6)), v: new THREE.Vector3(3, 2, 0), life: 20 }));
  for (let i = 0; i < 600 && !b.asleep; i++) updateBodies(STEP);
  assert.ok(b.asleep, 'тело не остановилось'); assert.ok(b.p.y > -0.1 && b.p.y < 0.2, 'высота ' + b.p.y);
  assert.ok(Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(b.q).y) > 0.9, 'деталь стоит на ребре');
  for (let i = 0; i < 1100; i++) updateBodies(STEP);
  assert.equal(bodies.length, 0); // через 20 секунд деталь исчезает
});
test('сбитый предмет перестаёт мешать, возвращённый — снова стоит', () => {
  // стенка 2×2 м поперёк z = 5 как предмет улицы
  const nv = 4, nt = 2, buf = new ArrayBuffer(8 + nv * 12 + nt * 12 + nt); new Uint32Array(buf, 0, 2).set([nv, nt]); new Float32Array(buf, 8, 12).set([4, 0, 5, 6, 0, 5, 6, 2, 5, 4, 2, 5]); new Uint32Array(buf, 8 + 48, 6).set([0, 1, 2, 0, 2, 3]);
  const c = new Collision('', 160, new Set(['0_0']), []), C = c.index('0_0', buf); c.cells.set('0_0', C);
  C.items = [{ name: 'фонарь' }]; C.own = new Uint16Array(2);
  assert.equal(c.touch(5, 5.5, 1, 0, 0.1, 1.5).o.name, 'фонарь'); assert.ok(c.collide(5, 5.5, 1, 0).hit); assert.ok(c.ray(5, 1, 0, 5, 1, 10) < 0.51); assert.equal(c.hitItem.name, 'фонарь');
  const keep = C.v.slice(); for (let i = 0; i < nv; i++) C.v[i * 3] += 1e6;
  assert.equal(c.touch(5, 5.5, 1, 0, 0.1, 1.5), null); assert.ok(!c.collide(5, 5.5, 1, 0).hit); assert.equal(c.ray(5, 1, 0, 5, 1, 10), 1); assert.equal(c.floor(5, 5, 3), null);
  C.v.set(keep); assert.ok(c.collide(5, 5.5, 1, 0).hit);
});
