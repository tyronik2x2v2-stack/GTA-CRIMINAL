// Инвентарь: вещь всегда лежит ровно в одном месте, вес и расстояние проверяет сервер
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initDonate, don } from '../../server/donate.js';
import { initThings, thingsMsg, thingsJoin, dropsNow, sweep, LIFE, MY_DROPS } from '../../server/things.js';
import { KG, GUN_KG, LIMIT, kgOf, weigh, carried, maxKg } from '../../server/kg.js';
import { ITEMS, EXTRA_ITEMS } from '../../www/js/items.js';

const accs = new Map(), players = new Map(), key = (n) => n.toLowerCase(), db = { getAccount: async (k) => accs.get(k) || null, putAccount: async (k, a) => { accs.set(k, a); }, getKV: async () => null, putKV: async () => {} }, all = [], send = (p, m) => p.out.push(m), broadcast = (m) => all.push(m);
await initDonate({ db, players, houses: {}, key, getAcc: async () => null, send, sys: () => {}, broadcast: () => {}, toAdmins: () => {}, findP: () => null, takeRate: () => true, nameRe: /./, reserved: () => false, tagOf: () => null, famCar: () => null }); initThings({ db, players, send, broadcast, key });
let id = 0, t = Date.now(); const join = (prof = {}) => { const name = 'Igrok_' + ++id, acc = { name, profile: { name, cash: 0, bank: 0, cars: [], inv: {}, weapons: {}, ...prof } }, p = { id, name, acc, x: id * 1000, y: 0, z: 0, mp: 'sa', out: [] }; accs.set(key(name), acc); players.set(id, p); return p; };
const go = (p, m) => { const n = p.out.length; thingsMsg(p, m, (t += 1000)); return p.out.slice(n).find((x) => x.t === 'inv'); }, inv = (p, k) => p.acc.profile.inv[k] || 0, gun = (p, k) => p.acc.profile.weapons[k] || 0;

test('у каждого предмета и оружия есть вес, файл веса у игры и сервера один', () => {
  assert.deepEqual(Object.keys(KG).sort(), [...Object.keys(ITEMS), ...Object.keys(EXTRA_ITEMS)].sort()); const src = fs.readFileSync(new URL('../../server/server.js', import.meta.url), 'utf8'), w = src.slice(src.indexOf('const WPN = {')); for (const m of w.slice(0, w.indexOf('\n};')).matchAll(/(\w+): \{/g)) assert.ok(GUN_KG[m[1]], m[1]);
  assert.equal(fs.readFileSync(new URL('../../server/kg.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../www/js/kg.js', import.meta.url), 'utf8')); assert.equal(weigh({ burger: 2, 'gun:pistol': 200, 'gun:grenade': 3 }), 0.6 + 1 + 1.5); assert.equal(maxKg(['pack']), LIMIT.me + LIMIT.pack);
});
test('передать: только рядом, не больше, чем есть, и ничего не удваивается', () => {
  const a = join({ inv: { medkit: 3 }, weapons: { pistol: 40, taser: 1 }, wsel: 'pistol' }), b = join(); assert.ok(go(a, { a: 'give', to: b.id, k: 'medkit', n: 2 }).err, 'далеко'); b.x = a.x + 2; assert.equal(go(a, { a: 'give', to: b.id, k: 'medkit', n: 2 }).a, 'gave'); assert.deepEqual([inv(a, 'medkit'), inv(b, 'medkit')], [1, 2]);
  assert.equal(go(a, { a: 'give', to: b.id, k: 'medkit', n: 99 }).n, 1); assert.ok(go(a, { a: 'give', to: b.id, k: 'medkit', n: 1 }).err); assert.deepEqual([inv(a, 'medkit'), inv(b, 'medkit')], [0, 3]); go(a, { a: 'give', to: b.id, k: 'gun:pistol', n: 1 }); assert.deepEqual([gun(a, 'pistol'), gun(b, 'pistol'), a.acc.profile.wsel], [0, 40, '']);
  assert.ok(go(a, { a: 'give', to: b.id, k: 'gun:taser', n: 1 }).err, 'служебное'); for (const n of [-5, 0, NaN, '1e9', null]) go(b, { a: 'give', to: a.id, k: 'medkit', n }); assert.equal(inv(a, 'medkit') + inv(b, 'medkit'), 3); for (const k of ['__proto__', 'constructor', 'gun:__proto__', 7, null]) assert.equal(go(b, { a: 'give', to: a.id, k, n: 1 }), undefined);
});
test('вес: лишнее не помещается, рюкзак добавляет место', () => {
  const a = join({ inv: { canister: 9 } }), b = join({ inv: { canister: 4 } }); b.x = a.x; assert.equal(go(a, { a: 'give', to: b.id, k: 'canister', n: 9 }).n, 1); assert.ok(go(a, { a: 'give', to: b.id, k: 'canister', n: 1 }).err); don(b.acc).on = ['pack']; assert.equal(go(a, { a: 'give', to: b.id, k: 'canister', n: 9 }).n, 1); assert.equal(inv(a, 'canister') + inv(b, 'canister'), 13); assert.ok(weigh(carried(b.acc.profile)) <= LIMIT.me + LIMIT.pack);
});
test('выбросить и подобрать: вещь видят все, берёт один, через 10 минут пропадает', () => {
  const a = join({ inv: { water: 5 }, weapons: { bat: 1 } }), b = join({ weapons: { bat: 1 } }); go(a, { a: 'drop', k: 'water', n: 3 }); const d = dropsNow()[0]; assert.deepEqual([d.k, d.n, inv(a, 'water')], ['water', 3, 2]); assert.ok(go(b, { a: 'take', i: d.i }).err, 'далеко'); b.x = a.x; b.v = {}; assert.ok(go(b, { a: 'take', i: d.i }).err, 'из машины'); b.v = null;
  assert.equal(go(b, { a: 'take', i: d.i }).n, 3); assert.ok(go(a, { a: 'take', i: d.i }).err, 'уже взяли'); assert.equal(inv(a, 'water') + inv(b, 'water'), 5); go(a, { a: 'drop', k: 'gun:bat', n: 1 }); const g = dropsNow()[0]; assert.ok(go(b, { a: 'take', i: g.i }).err, 'вторую биту не взять'); assert.equal(gun(b, 'bat'), 1); sweep(Date.now() + 9e6 + LIFE); assert.equal(dropsNow().length, 0); assert.equal(all.at(-1).a, 'gone');
  a.acc.profile.inv.burger = 99; for (let i = 0; i < MY_DROPS + 5; i++) go(a, { a: 'drop', k: 'burger', n: 1 }); assert.equal(dropsNow().length, MY_DROPS); sweep(Infinity); a.i = 'shop'; assert.ok(go(a, { a: 'drop', k: 'burger', n: 1 }).err, 'в помещении');
});
test('багажник и дом: только свои, с пределом веса; после продажи вещи возвращаются', () => {
  const a = join({ inv: { repair: 1, canister: 12, medkit: 1 }, weapons: { m4: 120 }, cars: [{ id: 7, model: 'x' }] }); assert.ok(go(a, { a: 'put', to: 8, k: 'repair', n: 1 }).err, 'чужая'); assert.ok(go(a, { a: 'put', to: 'home', k: 'repair', n: 1 }).err, 'дома нет');
  assert.equal(go(a, { a: 'put', to: 7, k: 'canister', n: 12 }).moved[1], 10); assert.ok(go(a, { a: 'put', to: 7, k: 'repair', n: 1 }).err, 'полон'); assert.equal(inv(a, 'canister') + a.acc.trunk[7].canister, 12); a.acc.profile.house = 3; assert.equal(go(a, { a: 'put', to: 'home', k: 'gun:m4', n: 1 }).home['gun:m4'], 120); assert.equal(gun(a, 'm4'), 0);
  assert.equal(go(a, { a: 'get', from: 7, k: 'canister', n: 1 }).cars[7].canister, 9); assert.ok(go(a, { a: 'get', from: 7, k: 'canister', n: 1e9 }).moved[1] <= 9); const sum = inv(a, 'canister') + (a.acc.trunk[7].canister || 0); assert.equal(sum, 12);
  a.acc.profile.cars = []; a.acc.profile.house = null; const m = go(a, { a: 'open' }); assert.equal(m.guns.m4, 120); assert.equal(inv(a, 'canister'), 12); assert.equal(gun(a, 'm4'), 120); assert.deepEqual([a.acc.trunk, a.acc.home], [{}, undefined]); assert.deepEqual(thingsJoin(a.acc), []);
});
test('кто в тюрьме, наручниках или на дуэли, вещи не передаёт', () => { const a = join({ inv: { water: 2 } }), b = join(); b.x = a.x; a.frozen = true; assert.equal(go(a, { a: 'give', to: b.id, k: 'water', n: 1 }), undefined); a.frozen = false; b.duel = {}; assert.ok(go(a, { a: 'give', to: b.id, k: 'water', n: 1 }).err); assert.equal(inv(a, 'water'), 2); });
