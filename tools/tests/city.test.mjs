// Бизнесы, достижения и рейтинг: деньги и владельцы только на сервере
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { TYPES, LEVELS, ACH, BIZ_MAX, SELL_BACK, initCity, cityMsg, cityState, settle, saleNear, checkAch, rank, renamed } from '../../server/city.js';
import { initDonate, don } from '../../server/donate.js';
import { places } from '../places.mjs';

const kv = {}, accs = new Map(), players = new Map(), all = [], key = (n) => n.toLowerCase(), B = JSON.parse(fs.readFileSync(new URL('../../server/places.json', import.meta.url)));
const db = { getAccount: async (k) => accs.get(k) || null, putAccount: async (k, a) => { accs.set(k, a); }, getKV: async (k) => kv[k] ?? null, putKV: async (k, v) => { kv[k] = JSON.parse(JSON.stringify(v)); } }, send = (p, m) => p.out.push(m), broadcast = (m) => all.push(m), getAcc = async (n) => accs.get(key(n)) || null;
await initDonate({ db, players, houses: {}, key, getAcc, send, sys: () => {}, broadcast, toAdmins: () => {}, findP: () => null, takeRate: () => true, nameRe: /./, reserved: () => false }); await initCity({ db, players, send, broadcast, sys: () => {}, key, getAcc, push: () => {} });
let id = 0; const join = (name, prof = {}) => { const acc = { name, ach: Object.fromEntries(ACH.map((a) => [a.id, 1])), profile: { name, cash: 0, bank: 0, level: 1, playedMin: 0, cars: [], ...prof } }, p = { id: ++id, name, acc, x: 0, z: 0, out: [] }; accs.set(key(name), acc); players.set(p.id, p); return p; };
const last = (p) => p.out.at(-1), at = (p, b) => { p.x = b.x; p.z = b.z; }, biz = (p, a, b, more) => cityMsg(p, { b: 'biz', a, id: b.id, ...more }), of = (t) => B.find((b) => b.t === t), total = (p) => p.acc.profile.cash + p.acc.profile.bank, HOUR = 3600e3;

test('список бизнесов на сервере совпадает с картой', async () => { assert.deepEqual(B, await places()); assert.equal(new Set(B.map((b) => b.id)).size, B.length); for (const b of B) assert.ok(TYPES[b.t]); });
test('покупка: нужны деньги, надо быть рядом, занятый бизнес не продаётся', () => {
  const b = of('shop'), p = join('Ivan_Petrov', { cash: 1000, bank: 130000 }), q = join('Oleg_Sidorov', { cash: 9e6 }); biz(p, 'buy', b); assert.match(last(p).err, /Подъедьте/); at(p, b); biz(p, 'buy', b); assert.match(last(p).ok, /ваш/); assert.equal(total(p), 131000 - TYPES.shop.price); assert.equal(last(p).cash + last(p).bank, -TYPES.shop.price);
  assert.equal(kv.city.biz[b.id].o, 'Ivan_Petrov', 'записано сразу'); assert.equal(cityState().biz[b.id], 'Ivan_Petrov'); at(q, b); biz(q, 'buy', b); assert.ok(last(q).err); assert.equal(q.acc.profile.cash, 9e6); for (const a of ['take', 'stock', 'up', 'sell']) { biz(q, a, b); assert.match(last(q).err, /не ваш/); }
  const g = of('gas'); at(p, g); biz(p, 'buy', g); assert.match(last(p).err, /Недостаточно/); cityMsg(p, { b: 'biz', a: 'buy', id: '__proto__' }); assert.ok(last(p).err);
  let n = 0; for (const x of B.filter((y) => y.t === 'gas')) { at(q, x); biz(q, 'buy', x); if (last(q).ok) n++; } assert.equal(n, BIZ_MAX, 'не больше двух на игрока');
});
test('доход идёт, пока есть товар, и забирается один раз', () => {
  const b = of('shop'), p = [...players.values()][0], s = settle(b); s.at -= 10 * HOUR; s.cash = 0; s.stock = 4; settle(b); assert.equal(Math.round(s.cash), Math.round(TYPES.shop.hour * 4 - 10 * 120000 * 0.0006), 'четыре часа товара минус налог за 10 часов'); assert.equal(s.stock, 0); const was = p.acc.profile.bank;
  biz(p, 'take', b); assert.equal(p.acc.profile.bank - was, Math.round(TYPES.shop.hour * 4 - 10 * 120000 * 0.0006)); biz(p, 'take', b); assert.ok(last(p).err);
  p.acc.profile.bank = 100000; biz(p, 'stock', b); const fill = 100000 - total(p) + 0; assert.ok(fill > 0); assert.ok(Math.abs(settle(b).stock - LEVELS[0].stock) < 0.01); assert.ok(fill < LEVELS[0].stock * TYPES.shop.hour, 'товар дешевле дохода');
  p.acc.profile.bank = 0; p.acc.profile.cash = 0; biz(p, 'up', b); assert.ok(last(p).err); p.acc.profile.cash = 1e6; for (let i = 0; i < 5; i++) biz(p, 'up', b); assert.equal(settle(b).lv, 3); assert.ok(last(p).err);
});
test('доля с покупок: не со своих, не больше предела, машины и тюнинг только через сервер', () => {
  const b = of('shop'), p = [...players.values()][0], q = [...players.values()][1], s = settle(b); s.cash = 0; at(p, b); biz(p, 'sale', b, { sum: 1000 }); assert.ok(settle(b).cash < 1); for (let i = 0; i < 9; i++) biz(q, 'sale', b, { sum: 1000 }); assert.ok(Math.abs(settle(b).cash - 300) < 1, 'не больше 3000 в минуту'); biz(q, 'sale', b, { sum: -5e6 }); biz(q, 'sale', b, { sum: 'x' }); assert.ok(settle(b).cash >= 300);
  const d = of('dealer'), r = join('Boss_Rich', { cash: 1e6 }); at(r, d); biz(r, 'buy', d); assert.ok(last(r).ok); q.saleAt = 0; settle(d).cash = 0; biz(q, 'sale', d, { sum: 3000 }); assert.ok(settle(d).cash < 1); at(q, d); saleNear(q, 'dealer', 50000); assert.ok(Math.abs(settle(d).cash - 5000) < 1);
});
test('продажа возвращает меньше, чем вложено, и освобождает бизнес', () => { const b = of('dealer'), r = [...players.values()].find((x) => x.name === 'Boss_Rich'), was = total(r); settle(b).cash = 0; biz(r, 'sell', b); assert.ok(Math.abs(total(r) - was - TYPES.dealer.price * SELL_BACK) < 5); assert.equal(cityState().biz[b.id], undefined); assert.equal(all.at(-1).o, null); });
test('достижения выдаются сами и один раз', () => { const p = join('New_Man', { playedMin: 61, level: 3, cars: [{ model: 'x' }] }); p.acc.ach = {}; checkAch(p); const got = Object.keys(p.acc.ach).sort(); assert.deepEqual(got, ['c1', 'h1', 'l3']); const vc = don(p.acc).vc, bank = p.acc.profile.bank; assert.equal(vc, ACH.filter((a) => got.includes(a.id)).reduce((s, a) => s + a.vc, 0)); checkAch(p); assert.equal(don(p.acc).vc, vc); assert.equal(p.acc.profile.bank, bank); assert.equal(new Set(ACH.map((a) => a.id)).size, ACH.length); cityMsg(p, { a: 'ach' }); assert.equal(last(p).list.length, ACH.length); });
test('рейтинг: по убыванию, без повторов, администраторы не в списке богатых, ник меняется', () => { const a = join('Rich_One', { cash: 5e6 }), b = join('Rich_Two', { cash: 6e6 }), c = join('Main_Admin', { cash: 9e9 }); c.acc.admin = 5; for (const p of [a, b, c, a]) rank(p.acc); cityMsg(a, { a: 'top' }); const l = last(a).tops.money.list.map((r) => r.n); assert.equal(l.indexOf('Rich_Two'), 0); assert.equal(l.filter((n) => n === 'Rich_One').length, 1); assert.ok(!l.includes('Main_Admin')); renamed('Rich_Two', 'Rich_New'); cityMsg(a, { a: 'top' }); assert.equal(last(a).tops.money.list[0].n, 'Rich_New'); renamed('Ivan_Petrov', 'Ivan_New'); assert.equal(cityState().biz[of('shop').id], 'Ivan_New'); });
