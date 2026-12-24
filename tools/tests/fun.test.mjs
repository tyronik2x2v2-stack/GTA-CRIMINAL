import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initFun, funMsg, funState, medalOf, LIMIT, SPOT_PAY, SPOTS_VC, WANTED, MEDALS } from '../../server/fun.js';
import { RACES, SPOTS, DROPS } from '../../server/races.js';
import { initDonate, don } from '../../server/donate.js';

const read = (f) => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8'), out = [], all = [];
await initDonate({ db: { getKV: async () => null, putKV() {}, putAccount() {} }, players: new Map(), houses: {}, key: (n) => n.toLowerCase(), getAcc: async () => null, send() {}, sys() {}, broadcast() {}, toAdmins() {}, findP: () => null, takeRate: () => true, nameRe: /./, reserved: () => false, tagOf: () => null, famCar: () => null });
await initFun({ db: { getKV: async () => null, putKV() {}, putAccount() {} }, send: (p, m) => out.push([p, m]), broadcast: (m) => all.push(m), key: (n) => n.toLowerCase() });
const join = (name) => ({ id: 7, x: 0, y: 0, z: 0, v: { m: 'sultan', d: 7, seat: 0 }, acc: { name, profile: { name, cash: 0, inv: {} } } });
const last = (p, a) => out.filter(([q, m]) => q === p && m.a === a).at(-1)?.[1], err = (p) => out.filter(([q, m]) => q === p && m.err).at(-1)?.[1].err;
// проехать трассу за sec секунд
const ride = (p, r, sec, t) => { [p.x, , p.z] = r.cp[0]; funMsg(p, { a: 'race', id: r.id }, t); t += 3000; const n = r.cp.length - 1; for (let i = 1; i <= n; i++) { [p.x, , p.z] = r.cp[i]; funMsg(p, { a: 'cp', i, ms: Math.round((sec * 1000 * i) / n) }, t + Math.round((sec * 1000 * i) / n)); } return t + sec * 1000 + 5000; };

test('трассы в игре и на сервере одни и те же и на них есть дорога', () => {
  assert.equal(read('server/races.js'), read('www/js/races.js'));
  for (const r of RACES) { assert.ok(r.cp.length > 8 && r.gold < r.silver && r.silver < r.bronze, r.id); for (let i = 1; i < r.cp.length; i++) { const d = Math.hypot(r.cp[i][0] - r.cp[i - 1][0], r.cp[i][2] - r.cp[i - 1][2]); assert.ok(d > 25 && d < 700, `${r.id} ворота ${i}: ${d}`); } }
  assert.equal(new Set(SPOTS.map((s) => s.join())).size, SPOTS.length);
});
test('гонка: медали, награды, рекорд; пропустить ворота нельзя', () => {
  const p = join('Racer_One'), r = RACES[0]; let t = Date.parse('2026-12-24T09:00:00Z'); assert.equal(medalOf(r, r.gold), 3);
  t = ride(p, r, r.bronze - 1, t); let f = last(p, 'finish'); assert.equal(f.md, 1); assert.equal(p.acc.profile.cash, MEDALS[1][1]); assert.equal(f.place, 1);
  t = ride(p, r, r.gold - 1, t); f = last(p, 'finish'); assert.equal(f.md, 3); assert.equal(p.acc.profile.cash, MEDALS[3][1], 'доплата до золота, а не вся награда ещё раз'); assert.ok(f.record);
  t = ride(p, r, r.gold - 1, t); assert.equal(p.acc.profile.cash, MEDALS[3][1] + MEDALS[3][2]);
  const n = out.filter(([, m]) => m.a === 'finish').length; [p.x, , p.z] = r.cp[0]; funMsg(p, { a: 'race', id: r.id }, t); [p.x, , p.z] = r.cp.at(-1); funMsg(p, { a: 'cp', i: r.cp.length - 1, ms: 1 }, t + 60000); assert.equal(out.filter(([, m]) => m.a === 'finish').length, n);
  t = ride(p, r, 5, t + 90000); assert.equal(out.filter(([, m]) => m.a === 'finish').length, n, 'за пять секунд не проехать'); assert.match(err(p), /не засчитана/);
  const q = join('Racer_Two'); ride(q, r, r.gold - 10, t); assert.equal(all.at(-1).name, 'Racer_Two'); assert.equal(funState(p.acc, t).top[r.id][0][0], 'Racer_Two'); assert.equal(last(q, 'finish').place, 1);
  for (let i = 0; i < 30; i++) t = ride(p, r, r.gold - 1, t); assert.ok(p.acc.fun.n.race <= LIMIT.race);
});
test('трюки: трамплин один раз, за все — VC, в день оплачивается не больше предела', () => {
  const p = join('Stunt_Man'); let t = Date.parse('2026-12-24T09:00:00Z'); const jump = (d = 40) => funMsg(p, { a: 'stunt', d, h: 5, f: 0 }, (t += 4000));
  jump(10); assert.equal(p.acc.profile.cash, 0); [p.x, , p.z] = SPOTS[0]; jump(); assert.equal(p.acc.profile.cash, SPOT_PAY + 180); jump(); assert.equal(p.acc.profile.cash, SPOT_PAY + 360); const vc = don(p.acc).vc;
  for (const s of SPOTS.slice(1)) { [p.x, , p.z] = s; jump(); } assert.equal(p.acc.fun.sp.length, SPOTS.length); assert.equal(don(p.acc).vc, vc + SPOTS_VC); p.x = p.z = 0; for (let i = 0; i < 30; i++) jump(); assert.equal(p.acc.profile.cash, SPOT_PAY * SPOTS.length + 180 * LIMIT.stunt);
  p.v = null; const c = p.acc.profile.cash; t += 864e5; jump(); assert.equal(p.acc.profile.cash, c, 'пешком трюков нет');
});
test('угон на заказ: нужна та самая машина, в том самом месте, целость влияет на цену', () => {
  const p = join('Car_Thief'); let t = Date.parse('2026-12-24T09:00:00Z'); [p.x, p.z] = [1743, 1858]; funMsg(p, { a: 'order' }, t); const o = last(p, 'order'); assert.ok(WANTED[o.model]); assert.equal(o.inv.lockpick, 1); assert.ok(DROPS.some((d) => d[0] === o.to[0]));
  const drop = (hp = 1) => funMsg(p, { a: 'drop', hp }, t); t += 60000; p.v.m = 'taxi'; [p.x, p.z] = [o.to[1], o.to[3]]; drop(); assert.equal(last(p, 'sold'), undefined); p.v.m = o.model; p.x += 200; drop(); assert.equal(last(p, 'sold'), undefined); p.x -= 200; drop(0.5); assert.equal(p.acc.profile.cash, Math.round(o.pay * 0.7 / 10) * 10); drop(); assert.equal(out.filter(([q, m]) => q === p && m.a === 'sold').length, 1);
  funMsg(p, { a: 'order' }, t + 1000); assert.match(err(p), /через/); funMsg(p, { a: 'order' }, (t += 130000)); assert.equal(last(p, 'order').fresh, 1); t += 16 * 60000; drop(); assert.match(err(p), /не дождался/); const c = join('Cop_Man'); c.acc.profile.faction = 'police'; funMsg(c, { a: 'order' }, t); assert.match(err(c), /государства/);
});
