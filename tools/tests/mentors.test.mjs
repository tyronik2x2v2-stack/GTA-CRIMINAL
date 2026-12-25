import test from 'node:test';
import assert from 'node:assert/strict';
import { initDonate, vipOf, lookOf } from '../../server/donate.js';
import { initMentors, mentorsMsg, mentorState, mentorsTick, PAY, DONE } from '../../server/mentors.js';

const accs = new Map(), players = new Map(), out = [], key = (n) => n.toLowerCase(), db = { getKV: async () => null, putKV() {}, putAccount: async (k, a) => { accs.set(k, a); } }, byName = (n) => [...players.values()].find((p) => key(p.acc.name) === key(n)), getAcc = async (n) => accs.get(key(n)) || null;
await initDonate({ db, players, houses: {}, key, getAcc, send: () => {}, sys() {}, broadcast() {}, toAdmins() {}, findP: () => null, takeRate: () => true, nameRe: /./, reserved: () => false, tagOf: () => null, famCar: () => null }); initMentors({ db, players, send: (p, m) => out.push([p, m]), key, getAcc, byName, muted: (p) => p.mute });
let id = 0, t = Date.UTC(2026, 11, 24, 9); const join = (name, level, o = {}) => { const a = { name, created: ++id, ip: 'ip' + id, profile: { name, level, cash: 0, bank: 0, inv: {}, cars: [] }, ...o }; accs.set(key(name), a); const p = { id: 100 + id, name, acc: a, ip: a.ip, x: 0, z: 0 }; players.set(p.id, p); return p; };
const go = (p, a, o = {}) => mentorsMsg(p, { a, ...o }, (t += 1000)), last = (p) => out.filter(([q]) => q === p).at(-1)?.[1], live = async (min, list) => { for (let i = 0; i < min * 4; i++) { t += 15000; for (const p of list) p.movedAt = t; await mentorsTick(t); } };

test('новичок зовёт, наставник берёт; за 10 минут рядом платят обоим, вдали и стоя на месте — нет', async () => {
  const q = join('Old_One', 5), p = join('New_One', 1), low = join('Mid_One', 3); assert.equal(mentorState(low, t).role, null); await go(p, 'ask'); assert.equal(last(p).asked, 1); assert.equal(last(q).ask, 'New_One'); assert.equal(mentorState(q, t).list[0].want, 1);
  await go(low, 'take', { id: p.id }); assert.match(last(low).err, /с 4 уровня/); await go(q, 'take', { id: p.id }); assert.equal(p.acc.mt.by, 'Old_One'); assert.equal(last(p).mentor, 'Old_One'); assert.equal(last(q).new, 'New_One');
  await live(10, [p, q]); assert.equal(p.acc.profile.cash, PAY.pupil.money); assert.equal(q.acc.profile.cash, PAY.mentor.money); q.x = 500; await live(20, [p, q]); assert.equal(q.acc.profile.cash, PAY.mentor.money); q.x = 0; await live(20, [p]); assert.equal(q.acc.profile.cash, PAY.mentor.money, 'наставник стоит без дела');
  p.acc.profile.level = 3; await mentorsTick(t); assert.ok(!p.acc.mt.done, 'мало времени вместе'); await live(10, [p, q]); await live(5, [p, q]); assert.equal(p.acc.profile.cash, 2 * PAY.pupil.money + DONE.pupil.money); assert.equal(q.acc.profile.cash, 2 * PAY.mentor.money + DONE.mentor.money); assert.equal(p.acc.profile.inv.medkit, 2); assert.equal(lookOf(q.acc).mt, 1); assert.equal(mentorState(q, t).l.length, 0);
  p.acc.profile.level = 1; await go(p, 'ask'); assert.match(last(p).err, /до 3 уровня/, 'второй раз учеником не стать'); players.clear();
});
test('предложение ждёт согласия; час в день; отказ начинает время заново', async () => {
  const q = join('Tutor_A', 6), p = join('Pupil_A', 1); await go(q, 'take', { id: p.id }); assert.equal(last(p).a, 'offer'); assert.ok(!p.acc.mt?.by); await go(p, 'yes'); assert.equal(p.acc.mt.by, 'Tutor_A');
  await live(90, [p, q]); assert.equal(p.acc.profile.cash, 6 * PAY.pupil.money, 'не больше часа в день'); t += 864e5; await live(10, [p, q]); assert.equal(p.acc.profile.cash, 7 * PAY.pupil.money);
  await go(p, 'msg', { id: q.id, x: 'привет' }); assert.equal(last(q).x, 'привет'); p.mute = 1; await go(p, 'msg', { id: q.id, x: 'ещё' }); assert.match(last(p).err, /мут/); q.x = 40; await go(p, 'where', { id: q.id }); assert.equal(last(p).x, 40); const z = join('Alien_A', 1); await go(z, 'where', { id: q.id }); assert.match(last(z).err, /не в игре/); await go(z, 'msg', { id: q.id, x: 'спам' }); assert.match(last(z).err, /не в игре/);
  await go(p, 'quit'); assert.ok(!p.acc.mt.by); assert.equal(p.acc.mt.min, 0); assert.equal(q.acc.mt.l.length, 0); assert.equal(last(q).left, 'Pupil_A'); await go(p, 'ask'); await go(q, 'take', { id: p.id }); await go(q, 'drop', { id: p.acc.created }); assert.ok(!p.acc.mt.by); players.clear();
});
test('не больше трёх учеников; с одного адреса — один; за трёх выпущенных VIP', async () => {
  const q = join('Tutor_B', 9, { ip: 'home' }), l = []; for (const n of ['P_One', 'P_Two', 'P_Three', 'P_Four']) l.push(join(n, 1, n < 'P_T' ? { ip: 'home' } : {})); for (const p of l) { await go(p, 'ask'); await go(q, 'take', { id: p.id }); } assert.equal(q.acc.mt.l.length, 3); assert.match(last(q).err, /не больше 3/);
  for (const p of l.slice(0, 3)) p.acc.profile.level = 3; await live(21, [...l, q]); assert.equal(q.acc.mt.n, 3); assert.equal(vipOf(q.acc), 1); const twin = join('Twin_B', 1, { ip: 'home' }); await go(twin, 'ask'); await go(q, 'take', { id: twin.id }); assert.match(last(q).err, /одного адреса/); players.clear();
});
