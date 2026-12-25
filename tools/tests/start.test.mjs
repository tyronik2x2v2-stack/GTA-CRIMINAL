// Новичок: шаги первого дня идут по порядку, награда один раз, права и машину сервер проверяет сам
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { initDonate, don } from '../../server/donate.js';
import { initStart, startMsg, startState, giftTime, giftsOf, tick } from '../../server/start.js';
import { FIRST, DAILY } from '../../server/playgifts.js';
import { ownCars } from '../../server/donate.js';
import { STEPS, prizeText } from '../../server/firststeps.js';

export const accs = new Map(), players = new Map(), key = (n) => n.toLowerCase(), db = { getAccount: async (k) => accs.get(k) || null, putAccount: async (k, a) => { accs.set(k, a); }, getKV: async () => null, putKV: async () => {} }, send = (p, m) => p.out.push(m);
await initDonate({ db, players, houses: {}, key, getAcc: async () => null, send, sys: () => {}, broadcast: () => {}, toAdmins: () => {}, findP: () => null, takeRate: () => true, nameRe: /./, reserved: () => false, tagOf: () => null, famCar: () => null }); initStart({ db, players, send, key });
let id = 0; const join = (name, prof = {}) => { const acc = { name, profile: { name, level: 1, cash: 50, bank: 0, cars: [], inv: {}, licenses: {}, ...prof } }, p = { id: ++id, name, acc, x: 0, y: 0, z: 0, out: [] }; accs.set(key(name), acc); players.set(p.id, p); return p; };
const last = (p, a) => p.out.filter((m) => m.t === 'nb' && (!a || m.a === a)).at(-1);

test('список шагов и подарков в игре и на сервере один и тот же', () => { assert.equal(fs.readFileSync(new URL('../../server/playgifts.js', import.meta.url), 'utf8'), fs.readFileSync(new URL('../../www/js/playgifts.js', import.meta.url), 'utf8')); const f = (d) => fs.readFileSync(new URL(`../../${d}/firststeps.js`, import.meta.url), 'utf8'); assert.equal(f('server'), f('www/js')); for (const s of STEPS) assert.ok(prizeText(s.prize).length > 3 && s.hint && s.poi, s.k); assert.equal(prizeText({ money: 1500, inv: { water: 2 } }), '$1 500, вода ×2'); });
test('шаги идут по порядку, награда за каждый один раз', () => {
  const p = join('Ivan_Novyi'); let t = 1e6; const go = (k) => startMsg(p, { a: 'step', k }, (t += 5000)); assert.equal(startState(p.acc).q, 0);
  go('car'); go('job'); assert.equal(startState(p.acc).q, 0, 'через шаг нельзя'); assert.equal(p.acc.profile.cash, 50); go('ride'); assert.equal(last(p, 'step').q, 1); assert.equal(p.acc.profile.cash, 150); startMsg(p, { a: 'step', k: 'job' }, t + 100); assert.equal(startState(p.acc).q, 1, 'не чаще раза в полторы секунды'); go('ride'); assert.equal(p.acc.profile.cash, 150, 'второй раз нет'); go('job'); go('food'); assert.equal(p.acc.profile.inv.burger, 2); go('hall');
  go('licence'); assert.equal(startState(p.acc).q, 4, 'без прав не засчитано'); p.acc.profile.licenses.car = true; go('licence'); go('car'); assert.equal(startState(p.acc).q, 5, 'без машины не засчитано'); p.acc.profile.cars = [{ id: 1, model: 'bike' }]; const vc = don(p.acc).vc; go('car');
  assert.equal(startState(p.acc).q, STEPS.length); assert.equal(don(p.acc).vc, vc + 50); assert.equal(p.acc.profile.cash, 50 + STEPS.reduce((a, s) => a + s.prize.money, 0)); go('car'); go('__proto__'); assert.equal(don(p.acc).vc, vc + 50);
});
test('опытному игроку первый день не показывают', () => { assert.equal(startState(join('Oleg_Staryi', { level: 9 }).acc).q, STEPS.length); });
test('подарки за время: по порядку, раньше срока не взять, стоящему на месте время не идёт', () => {
  const p = join('Anna_Igrok', { gender: 'f' }); let t = Date.parse('2026-12-24T09:00:00Z'); const play = (min) => { for (let i = 0; i < min * 12; i++) { p.x += 3; giftTime(p, 5, (t += 5000)); } }, take = () => startMsg(p, { a: 'gift' }, (t += 1000));
  play(4); take(); assert.equal(giftsOf(p.acc, t).got, 0); assert.equal(p.acc.profile.cash, 50); play(1); assert.equal(last(p, 'ready').g.got, 0); take(); take(); assert.equal(giftsOf(p.acc, t).got, 1); assert.equal(p.acc.profile.cash, 1050); assert.equal(p.acc.profile.inv.burger, 2);
  const was = giftsOf(p.acc, t).sec; for (let i = 0; i < 400; i++) giftTime(p, 5, (t += 5000)); assert.ok(giftsOf(p.acc, t).sec - was <= 155, 'стоит на месте'); play(10); take(); assert.deepEqual(p.acc.profile.wardrobe, [44]); play(15); const vc = don(p.acc).vc; take(); assert.equal(don(p.acc).vc, vc + 50);
  t += 864e5; play(30); take(); const c = p.acc.profile.cars[0]; assert.equal(c.model, 'sport'); assert.ok(c.vc && c.until > Date.now() + 23 * 36e5); assert.equal(ownCars(p.acc), 0, 'временная машина своей не считается'); assert.equal(giftsOf(p.acc, t).got, FIRST.length);
  play(60); take(); assert.equal(p.acc.profile.cars.length, 1); assert.equal(giftsOf(p.acc, t + 864e5).got, 0, 'на другой день набор дня'); assert.equal(giftsOf(p.acc, t + 864e5).first, 0); t += 864e5; const cash = p.acc.profile.cash; play(5); take(); assert.equal(p.acc.profile.cash, cash + DAILY[0][1].money);
  c.until = Date.now() - 1; tick(); assert.equal(p.acc.profile.cars.length, 0); assert.ok(last(p, 'back'));
});
