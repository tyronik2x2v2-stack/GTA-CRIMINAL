// Тюнинг и номера: цены считает сервер, номера не повторяются, вид машины берётся из гаража, а не из сообщения игры
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PARTS, tuneBill, cleanTune, platePrice, partPrice, tuneStr, parseTune, tuneK, randomPlate, PLATE_RE, NEON_PRICE } from '../../www/js/tunes.js';
import { initDonate, initCars, carMsg, lookCar } from '../../server/donate.js';

const kv = {}, out = [], accs = new Map(), key = (n) => n.toLowerCase();
const db = { getAccount: async (k) => accs.get(k) || null, putAccount: async (k, a) => { accs.set(k, a); }, getKV: async (k) => kv[k] ?? null, putKV: async (k, v) => { kv[k] = v; } };
await initDonate({ db, players: new Map(), houses: {}, key, getAcc: async (n) => accs.get(key(n)), send: (p, m) => out.push(m), sys: () => {}, broadcast: () => {}, toAdmins: () => {}, findP: () => null, takeRate: () => true });
const join = (name, prof = {}) => { const acc = { name, profile: { name, cash: 0, bank: 0, cars: [], ...prof } }; initCars(acc); return { id: 1, name, acc }; }, last = () => out.at(-1);

test('server/tunes.js — точная копия файла игры', () => assert.equal(fs.readFileSync(new URL('../../server/tunes.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../www/js/tunes.js', import.meta.url), 'utf8')));
test('запись чистится, вид для других передаётся строкой', () => {
  assert.deepEqual(cleanTune({ e: 9, b: 2, g: -1, h: 3, n: 99, w: 2, x: 5, __proto__: { t: 3 } }), { b: 2, h: 3, t: 3, w: 2 }); assert.deepEqual(cleanTune('нет'), {});
  const t = { e: 3, h: 2, t: 1, n: 5, w: 3 }; assert.equal(tuneStr(t), 'h2t1n5w3'); assert.deepEqual(parseTune(tuneStr(t)), { h: 2, t: 1, n: 5, w: 3 }); assert.deepEqual(tuneK(null), { acc: 1, top: 1, brk: 1, grip: 1 });
});
test('цены: доля от машины, возврат к заводу бесплатный, красивые номера дороже', () => {
  for (const k of Object.keys(PARTS)) for (let l = 1; l < 4; l++) { assert.ok(partPrice(k, l, 9000) >= PARTS[k].min[l]); assert.ok(partPrice(k, l, 9000) > partPrice(k, l - 1, 9000)); assert.ok(partPrice(k, l, 320000) >= partPrice(k, l, 9000)); }
  assert.equal(tuneBill(9000, { tn: { e: 3 } }, { tn: {} }).sum, 0); assert.equal(tuneBill(9000, { tn: { n: 1 } }, { tn: { n: 1 } }).rows.length, 0); assert.equal(tuneBill(9000, {}, { tn: { n: 2 } }).sum, NEON_PRICE);
  assert.ok(platePrice('A777AA77') > platePrice('A777BC77')); assert.ok(platePrice('A777BC77') > platePrice('A111BC77')); assert.equal(platePrice('A123BC77'), 10000); assert.equal(platePrice('Z123BC77'), 0);
  for (let i = 0; i < 200; i++) assert.match(randomPlate(), PLATE_RE);
});
test('мастерская списывает деньги один раз и только за своё', () => {
  const p = join('Ivan_Petrov', { cash: 1000, bank: 100000, cars: [{ model: 'vaz2107', color: '#111111' }] }), c = p.acc.profile.cars[0]; assert.match(c.pl, PLATE_RE);
  carMsg(p, { a: 'tune', id: c.id, tn: { e: 1, n: 3 }, c: '#ff0000m' }); const sum = partPrice('e', 1, 9000) + NEON_PRICE + 4000; assert.equal(last().tuned, c.id); assert.equal(p.acc.profile.cash + p.acc.profile.bank, 101000 - sum); assert.deepEqual(c.tn, { e: 1, n: 3 }); assert.equal(c.color, '#ff0000m');
  carMsg(p, { a: 'tune', id: c.id, tn: { e: 1, n: 3 } }); assert.ok(last().err); carMsg(p, { a: 'tune', id: 77, tn: { e: 3 } }); assert.ok(last().err);
  carMsg(p, { a: 'tune', id: c.id, c: '#ff0000c' }); assert.ok(last().err, 'хром — только у эксклюзивов'); carMsg(p, { a: 'tune', id: c.id, pl: 'XXX' }); assert.ok(last().err);
  p.acc.profile.cash = p.acc.profile.bank = 0; carMsg(p, { a: 'tune', id: c.id, tn: { e: 3 } }); assert.ok(last().err); assert.deepEqual(c.tn, { e: 1, n: 3 });
});
test('номер занять дважды нельзя, после продажи он свободен', () => {
  const a = join('Anna_Volkova', { cash: 500000, cars: [{ model: 'vaz2107', color: '#111111' }] }), b = join('Oleg_Sidorov', { cash: 500000, cars: [{ model: 'vesta', color: '#111111' }] });
  carMsg(a, { a: 'tune', id: 1, pl: 'A777AA77' }); assert.equal(a.acc.profile.cars[0].pl, 'A777AA77'); assert.equal(a.acc.profile.cash, 500000 - platePrice('A777AA77'));
  carMsg(b, { a: 'tune', id: 1, pl: 'A777AA77' }); assert.match(last().err, /занят/); assert.deepEqual(lookCar(a, 1, 'vaz2107'), { tn: undefined, pl: 'A777AA77' }); assert.equal(lookCar(a, 1, 'vesta'), null); assert.equal(lookCar(a, 'x', 'vaz2107'), null);
  carMsg(a, { a: 'sell', id: 1 }); carMsg(b, { a: 'tune', id: 1, pl: 'A777AA77' }); assert.equal(b.acc.profile.cars[0].pl, 'A777AA77');
  const was = b.acc.profile.cars[0].pl; carMsg(b, { a: 'tune', id: 1, pl: 'new' }); assert.notEqual(b.acc.profile.cars[0].pl, was); assert.match(b.acc.profile.cars[0].pl, PLATE_RE);
});
