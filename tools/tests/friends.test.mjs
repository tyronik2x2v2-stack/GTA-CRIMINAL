import test from 'node:test';
import assert from 'node:assert/strict';
import { initDonate, don, vipOf } from '../../server/donate.js';
import { initFriends, friendsMsg, friendsState, friendsTick, GROWN, FRIEND, WELCOME } from '../../server/friends.js';

const accs = new Map(), players = new Map(), out = [], key = (n) => n.toLowerCase(), db = { getKV: async () => null, putKV() {}, putAccount: async (k, a) => { accs.set(k, a); } }, byName = (n) => [...players.values()].find((p) => key(p.acc.name) === key(n)), send = (p, m) => out.push([p, m]), getAcc = async (n) => accs.get(key(n)) || null;
await initDonate({ db, players, houses: {}, key, getAcc, send: () => {}, sys() {}, broadcast() {}, toAdmins() {}, findP: () => null, takeRate: () => true, nameRe: /./, reserved: () => false, tagOf: () => null, famCar: () => null }); initFriends({ db, players, send, key, getAcc, byName });
let id = 0; const T = Date.now(), acc = (name, o = {}) => { const a = { name, created: T - 1000, ip: 'ip' + ++id, profile: { name, level: 1, cash: 0, bank: 0, inv: {}, cars: [] }, ...o }; accs.set(key(name), a); return a; }, join = (a) => { const p = { id: ++id, acc: a, ip: a.ip }; players.set(p.id, p); return p; };
const err = (p) => out.filter(([q, m]) => q === p && m.err).at(-1)?.[1].err; let t = T; const name = (p, n) => friendsMsg(p, { a: 'name', n }, (t += 2000));

test('друг назван, на 3 уровне награда обоим, один раз', async () => {
  const old = acc('Old_Player', { created: T - 9e8 }), q = join(old), a = acc('New_One'), p = join(a); await name(p, 'Nobody_Here'); assert.match(err(p), /нет/); await name(p, 'new_one'); assert.match(err(p), /Себя/); await name(p, ' old player '); assert.equal(a.ref.by, 'Old_Player'); assert.equal(a.profile.cash, WELCOME.money); assert.deepEqual(friendsState(old).l, [['New_One', 0]]);
  await name(p, 'Old_Player'); assert.match(err(p), /уже назвали/); await friendsTick(); assert.equal(old.profile.cash, 0); a.profile.level = 3; await friendsTick(); await friendsTick(); assert.equal(a.profile.cash, WELCOME.money + GROWN.money); assert.equal(old.profile.cash, FRIEND.money); assert.equal(friendsState(old).n, 1); assert.ok(out.some(([x, m]) => x === q && m.a === 'got' && m.money === FRIEND.money));
});
test('друг не в сети: деньги ждут в банке, новость при входе; за трёх друзей — VIP', async () => {
  const old = acc('Far_Away', { created: T - 9e8 }); for (const n of ['Aa_Aa', 'Bb_Bb', 'Cc_Cc']) { const a = acc(n), p = join(a); await name(p, 'Far_Away'); a.profile.level = 3; await friendsTick(); }
  assert.equal(old.profile.bank, 3 * FRIEND.money); assert.equal(old.profile.cash, 0); assert.equal(vipOf(old), 1); const s = friendsState(old); assert.equal(s.news.length, 4); assert.equal(friendsState(old).news, undefined);
});
test('награду нельзя собрать со своих же аккаунтов и задним числом', async () => {
  acc('Boss_Man', { created: T - 9e8, ip: 'home' }); const p1 = join(acc('Twin_A', { ip: 'home' })), p2 = join(acc('Twin_B', { ip: 'home' })); await name(p1, 'Boss_Man'); assert.ok(p1.acc.ref); await name(p2, 'Boss_Man'); assert.match(err(p2), /одного адреса/); assert.equal(p2.acc.ref, undefined);
  const hi = join(acc('High_Lvl')); hi.acc.profile.level = 5; await name(hi, 'Boss_Man'); assert.match(err(hi), /до 3 уровня/); const early = join(acc('Early_Bird', { created: T - 5e8 })); acc('Later_One', { created: T - 1e8 }); await name(early, 'Later_One'); assert.match(err(early), /раньше/); const aged = join(acc('Aged_One', { created: T - 20 * 864e5 })); await name(aged, 'Boss_Man'); assert.match(err(aged), /первые/);
  acc('Boss_Man2', { created: T - 9e8 }); await Promise.all([friendsMsg(p2, { a: 'name', n: 'Boss_Man2' }, (t += 2000)), friendsMsg(p2, { a: 'name', n: 'Boss_Man2' }, (t += 2000))]); assert.equal(p2.acc.profile.cash, WELCOME.money, 'два запроса подряд — одна награда');
});
