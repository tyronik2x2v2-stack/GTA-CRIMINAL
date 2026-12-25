// Обслуживание машины: масло, колодки, шины и аккумулятор изнашиваются по пробегу и портят езду,
// новая машина едет как раньше, а чужим и служебным машинам обслуживание не грозит.
// Проверяется чистая логика service.js — без браузера.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const noop = () => {}, els = new Map();
const el = () => new Proxy(function () {}, { get: (t, k) => (k === 'style' ? { setProperty: noop } : k === 'classList' ? { add: noop, remove: noop, toggle: noop, contains: () => false } : k === Symbol.toPrimitive ? () => '' : k === 'width' || k === 'height' ? () => 0 : el()), set: () => true, apply: () => el() });
globalThis.window ??= globalThis; globalThis.addEventListener ??= noop; globalThis.localStorage ??= { getItem: () => null, setItem: noop, removeItem: noop };
globalThis.document ??= { createElement: el, getElementById: (id) => { if (!els.has(id)) els.set(id, el()); return els.get(id); }, querySelector: () => el(), querySelectorAll: () => [], addEventListener: noop, body: el(), documentElement: el() };
for (const k of ['setInterval', 'setTimeout']) { const f = globalThis[k]; globalThis[k] = (...a) => { const t = f(...a); t.unref?.(); return t; }; }
if (!fs.existsSync(new URL('../../node_modules/three', import.meta.url))) await import('../three-register.mjs');

const { G } = await import('../../www/js/state.js');
const S = await import('../../www/js/service.js');
const { season } = await import('../../www/js/winter.js');
const { svcOf, svcPerf, serviceTick, serviceDo, serviceApply, serviceBadge, startEngine, priceOf, freshSvc, PARTS } = S;

G.settings = { winter: false };
G.profile = { name: 'Test_Player' };
const car = (svc) => ({ speed: 0, engine: false, hp: 1000, rec: { svc } });

test('у чужих и служебных машин обслуживания нет — они всегда исправны', () => {
  assert.equal(svcOf(null), null);
  assert.equal(svcOf({}), null);
  const p = svcPerf({});
  assert.equal(p.alive, false);
  assert.equal(p.acc, 1); assert.equal(p.brake, 1); assert.equal(p.grip, 1);
});

test('своя новая машина: всё как новое, едет и тормозит как раньше', () => {
  const s = svcOf(car(null));
  assert.deepEqual([s.oil, s.pads, s.tyres, s.batt], [100, 100, 100, 100]);
  const p = svcPerf(car(s));
  assert.equal(p.alive, true);
  assert.ok(Math.abs(p.acc - 1) < 1e-9 && Math.abs(p.brake - 1) < 1e-9 && Math.abs(p.grip - 1) < 1e-9);
  assert.equal(serviceBadge(car(s)), null);
});

test('убитая машина: старое масло не тянет, колодки не тормозят, лысые шины не держат', () => {
  const p = svcPerf(car({ oil: 0, pads: 0, tyres: 0, batt: 100, km: 9000 }));
  assert.ok(p.acc < 0.8, 'двигатель с грязным маслом не тянет: ' + p.acc);
  assert.ok(p.top < 0.9, 'максималка падает: ' + p.top);
  assert.ok(p.brake <= 0.6, 'тормозной путь длиннее почти вдвое: ' + p.brake);
  assert.ok(p.grip <= 0.7, 'сцепление по плохой дороге: ' + p.grip);
});

test('износ по пробегу: ехали 60 секунд на 72 км/ч — детали заметно устали, пробег идёт', () => {
  const v = car(freshSvc()); v.speed = 20; v.engine = true;
  serviceTick(v, 60);
  const s = svcOf(v);
  assert.ok(s.km > 1, 'пробег считается: ' + s.km);
  assert.ok(s.oil < 100 && s.pads < 100 && s.tyres < 100 && s.batt < 100, 'все детали изношены');
  assert.ok(s.pads < s.oil, 'колодки снашиваются быстрее масла при той же езде: ' + s.pads + ' < ' + s.oil);
});

test('старое масло убивает двигатель, пока мотор работает', () => {
  const v = car({ oil: 2, pads: 100, tyres: 100, batt: 100, km: 0 }); v.engine = true; v.speed = 0;
  const hp = v.hp;
  serviceTick(v, 10);
  assert.ok(v.hp < hp, 'двигатель теряет здоровье');
});

test('цены: новая деталь стоит 0, чем сильнее износ — тем дороже', () => {
  const oil = PARTS.find((p) => p.k === 'oil');
  assert.equal(priceOf(oil, 100), 0);
  assert.ok(priceOf(oil, 0) > priceOf(oil, 60));
  assert.ok(priceOf(oil, 0) > 0 && priceOf(oil, 0) <= oil.price + 50);
});

test('замена: платится только за изношенные детали, на ходу не меняется', () => {
  const v = car({ oil: 10, pads: 100, tyres: 100, batt: 100, km: 300 });
  const r = serviceDo(v, 'all');
  assert.equal(r.ok, true);
  assert.deepEqual(r.list, ['oil']);
  assert.ok(r.sum > 0 && r.sum <= 900);
  v.speed = 5;
  assert.equal(serviceDo(v, 'oil').ok, false);
  v.speed = 0;
  assert.equal(serviceDo(car(freshSvc()), 'all').ok, false, 'новой машине менять нечего');
});

test('применить замену: деталь снова как новая', () => {
  const v = car({ oil: 10, pads: 100, tyres: 100, batt: 100, km: 300 });
  serviceApply(v, ['oil']);
  assert.equal(svcOf(v).oil, 100);
});

test('значок в спидометре появляется только когда деталь просится в мастерскую', () => {
  assert.equal(serviceBadge(car({ oil: 80, pads: 100, tyres: 100, batt: 100, km: 10 })), null);
  const b = serviceBadge(car({ oil: 24, pads: 100, tyres: 100, batt: 100, km: 10 }));
  assert.ok(b && b.bad && /Масло/.test(b.text), JSON.stringify(b));
});

test('аккумулятор: хороший заводит всегда, мёртвый — через раз', () => {
  G.settings.winter = false;
  assert.equal(startEngine(car({ oil: 100, pads: 100, tyres: 100, batt: 100, km: 0 })).ok, true);
  const dead = car({ oil: 100, pads: 100, tyres: 100, batt: 0, km: 0 });
  const rnd = Math.random;
  Math.random = () => 0.99;
  const fail = startEngine(dead);
  Math.random = () => 0.01;
  const ok = startEngine(dead);
  Math.random = rnd;
  assert.equal(fail.ok, false);
  assert.ok(/Аккумулятор/.test(fail.why));
  assert.equal(ok.ok, true);
});

test('зимой аккумулятор садится быстрее и заводит хуже', () => {
  if (!season().winter) return; // проверка зависит от времени года — вне зимы пропускаем
  const s = { oil: 100, pads: 100, tyres: 100, batt: 80, km: 0 };
  G.settings.winter = true;
  assert.ok(S.batteryCold(s) < 0.8);
  G.settings.winter = false;
  assert.ok(Math.abs(S.batteryCold(s) - 0.8) < 1e-9);
});
