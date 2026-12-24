// Новый год: подарок берут один раз и только рядом, вещи тратятся на сервере, места меняются каждый день
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initDonate, don } from '../../server/donate.js';
import { initHoliday, holidayMsg, holidayState, holiday, spots, mine, yearOf, GOALS, PER_DAY } from '../../server/holiday.js';
import { GOODS } from '../../server/goods.js';

delete process.env.HOLIDAY; const accs = new Map(), players = new Map(), key = (n) => n.toLowerCase(), db = { getAccount: async (k) => accs.get(k) || null, putAccount: async (k, a) => { accs.set(k, a); }, getKV: async () => null, putKV: async () => {} }, send = (p, m) => p.out.push(m);
await initDonate({ db, players, houses: {}, key, getAcc: async () => null, send, sys: () => {}, broadcast: () => {}, toAdmins: () => {}, findP: () => null, takeRate: () => true, nameRe: /./, reserved: () => false, tagOf: () => null, famCar: () => null }); await initHoliday({ db, players, send, key, broadcast: () => {} });
const DATA = JSON.parse(fs.readFileSync(new URL('../../server/gifts.json', import.meta.url))), at = (s) => Date.parse(s + '+03:00'), NOW = at('2026-12-24T12:00:00');
let id = 0; const join = (name, prof = {}) => { const acc = { name, profile: { name, cash: 0, bank: 0, cars: [], inv: {}, ...prof } }, p = { id: ++id, name, acc, x: 0, y: 0, z: 0, mp: 1, out: [] }; accs.set(key(name), acc); players.set(p.id, p); return p; };
const last = (p, a) => p.out.filter((m) => m.t === 'ny' && (!a || m.a === a)).at(-1), go = (p, i) => { [p.x, p.y, p.z] = DATA.gifts[i]; };

test('праздник идёт с 15 декабря по 14 января по Москве', () => {
  for (const [d, v] of [['2026-12-14T23:59:00', false], ['2026-12-15T00:01:00', true], ['2027-01-14T23:59:00', true], ['2027-01-15T00:01:00', false], ['2026-07-01T00:00:00', false]]) assert.equal(holiday(at(d)), v, d);
  assert.equal(yearOf(at('2026-12-31T23:59:00')), 2027); assert.equal(yearOf(at('2027-01-05T00:00:00')), 2027); assert.equal(holidayState(join('Leto_Leto').acc, at('2026-07-01T00:00:00')), null);
});
test('места подарков: на улице, у всех одинаковые, на другой день другие', () => {
  const a = spots(NOW), b = spots(NOW + 864e5); assert.equal(new Set(a).size, PER_DAY); assert.deepEqual(a, spots(at('2026-12-24T00:01:00'))); assert.notDeepEqual(a, b); for (const [x, y, z] of DATA.gifts) assert.ok(Number.isFinite(x + z) && y < 800, 'не в помещении'); assert.equal(holidayState(join('Mesto_Mesto').acc, NOW).trees.length, DATA.trees.length);
});
test('подарок берут рядом, пешком и один раз', () => {
  const p = join('Ivan_Petrov'), i = spots(NOW)[0], other = DATA.gifts.findIndex((_, k) => !spots(NOW).includes(k)); let t = NOW;
  const take = (n) => holidayMsg(p, { a: 'take', i: n }, (t += 2000)); take(i); assert.equal(mine(p.acc, NOW).n, 0, 'издалека нельзя'); go(p, i); p.v = 5; take(i); assert.equal(mine(p.acc, NOW).n, 0, 'из машины нельзя'); p.v = null; take(i); assert.equal(last(p, 'got').i, i); assert.ok(last(p, 'got').text);
  const was = JSON.stringify(p.acc.profile); take(i); assert.equal(last(p).text, undefined); assert.equal(JSON.stringify(p.acc.profile), was, 'второй раз пусто'); go(p, other); take(other); assert.ok(last(p).err); for (const bad of ['__proto__', -1, 1.5, null, 1e9]) take(bad); assert.equal(mine(p.acc, NOW).n, 1);
  assert.deepEqual(mine(p.acc, NOW + 864e5).got, [], 'новый день'); assert.equal(mine(p.acc, NOW + 864e5).n, 1);
});
test('награды за число подарков: каждая один раз, вместо второй такой же вещи монеты', () => {
  const p = join('Oleg_Sidorov'); let t = NOW, n = 0; don(p.acc).acc.push('santa'); for (const g of GOALS) if (g[1].acc) assert.ok(GOODS.some((x) => x.id === g[1].acc), g[1].acc);
  for (let d = 0; d < 4; d++) for (const i of spots(NOW + d * 864e5)) { go(p, i); holidayMsg(p, { a: 'take', i }, (t = NOW + d * 864e5 + ++n * 1000)); }
  assert.equal(mine(p.acc, t).n, PER_DAY * 4); const goals = p.out.filter((m) => m.a === 'goal'); assert.deepEqual(goals.map((m) => m.n), GOALS.map((g) => g[0])); for (const a of ['santa', 'deer', 'sack']) assert.equal(don(p.acc).acc.filter((x) => x === a).length, 1); assert.ok(don(p.acc).vc >= 40 + 80 + 200 + 30);
});
test('ёлка: раз в день, с каждым днём больше', () => {
  const p = join('Anna_Volkova'); holidayMsg(p, { a: 'tree' }, NOW); assert.ok(last(p).err); [p.x, p.z] = DATA.trees[0]; holidayMsg(p, { a: 'tree' }, NOW); assert.equal(p.acc.profile.cash, 1000); assert.equal(p.acc.profile.inv.salut, 1); holidayMsg(p, { a: 'tree' }, NOW + 5000); assert.ok(last(p).err); assert.equal(p.acc.profile.cash, 1000);
  holidayMsg(p, { a: 'tree' }, NOW + 864e5); assert.equal(p.acc.profile.cash, 2250); assert.equal(last(p, 'tree').days, 2); holidayMsg(p, { a: 'tree' }, at('2026-12-31T12:00:00')); assert.equal(p.acc.profile.inv.salut, 5, 'в канун праздника втрое');
});
test('салют тратится на сервере и виден соседям, снежок не бросить за предел скорости', () => {
  const p = join('Petr_Ivanov', { inv: { salut: 1 } }), near = join('Sosed_Sosed'), far = join('Dalnii_Dalnii'); [p.x, p.z, near.x, near.z, far.x, far.z] = [5000, 5000, 5050, 5000, 9000, 9000];
  holidayMsg(p, { a: 'use', k: 'salut' }, NOW); assert.equal(p.acc.profile.inv.salut, 0); assert.deepEqual(last(p, 'used').inv, { salut: -1 }); assert.equal(last(near).a, 'salut'); assert.equal(last(far), undefined); holidayMsg(p, { a: 'use', k: 'salut' }, NOW + 9000); assert.ok(last(p).err); assert.equal(p.acc.profile.inv.salut, 0); holidayMsg(p, { a: 'use', k: 'medkit' }, NOW + 20000);
  holidayMsg(p, { a: 'snow', v: [1e9, 'x', -3] }, NOW); assert.deepEqual(last(near).v, [26, 0, -3]); const n = near.out.length; holidayMsg(p, { a: 'snow', v: [1, 1, 1] }, NOW + 100); assert.equal(near.out.length, n, 'не чаще трёх в секунду');
});
