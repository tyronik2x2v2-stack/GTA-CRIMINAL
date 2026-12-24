// Донат на сервере: монеты, VIP, эксклюзивы, пропуск, промокоды, гараж — деньги и вещи не берутся из воздуха
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { GOODS, VIP, PASS, REWARDS, SLOTS } from '../../server/goods.js';
import { initDonate, donMsg, donCmd, carMsg, initCars, mergeCars, don, vipOf, priceOf, skinAllowed, stateOf, minute } from '../../server/donate.js';
import { carPrices } from '../car-prices.mjs';

const accs = new Map(), kv = {}, players = new Map(), all = [], key = (n) => n.toLowerCase(), wait = () => new Promise((r) => setTimeout(r, 5));
const db = { getAccount: async (k) => accs.get(k) || null, putAccount: async (k, a) => { accs.set(k, a); }, getKV: async (k) => kv[k] ?? null, putKV: async (k, v) => { kv[k] = v; } };
const houses = { 7: 'Ivan_Petrov' };
const getAcc = async (n) => { let a = accs.get(key(n)); while (a?.moved) a = accs.get(key(a.moved)); return a || null; };
await initDonate({ db, players, houses, key, getAcc, send: (p, m) => p.out.push(m), sys: (p, text) => p.out.push({ t: 'sys', text }), broadcast: (m) => all.push(m), toAdmins: () => {}, findP: (a) => [...players.values()].find((p) => p.name === a || p.id === Number(a)), takeRate: () => true, nameRe: /^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/, reserved: (k) => k === 'main_admin' });
let id = 0;
const join = (name, prof = {}) => { const acc = { name, profile: { name, cash: 1000, bank: 0, cars: [], licenses: { car: false }, inv: { medkit: 0 }, ...prof } }, p = { id: ++id, name, acc, ip: '1', x: 0, z: 0, out: [] }; accs.set(key(name), acc); initCars(acc); players.set(p.id, p); return p; };
const last = (p) => p.out.at(-1);

test('цены машин на сервере совпадают с игрой', async () => assert.deepEqual(JSON.parse(fs.readFileSync(new URL('../../server/cars.json', import.meta.url))), await carPrices()));
test('каталог: у каждого товара есть цена или место в пропуске, номера не повторяются', () => {
  assert.equal(new Set(GOODS.map((g) => g.id)).size, GOODS.length); const inPass = new Set(REWARDS.flat().map((r) => r.acc || r.car || (r.skin && 's' + r.skin)).filter(Boolean));
  for (const g of GOODS) assert.ok(g.vc > 0 || g.ny || g.pass && inPass.has(g.id), g.id); // ny — награды новогоднего праздника
  const src = fs.readFileSync(new URL('../../www/js/models.js', import.meta.url), 'utf8'), n = src.slice(src.indexOf('export const SKINS'), src.indexOf('].map(([name, ped')).match(/^ {2}\['/gm).length;
  for (const g of GOODS.filter((x) => x.k === 'skin')) { assert.ok(g.s < n && g.s >= 46, 'скин ' + g.s); assert.ok(!skinAllowed({ don: { skins: [] } }, g.s)); }
});
test('покупка списывает монеты один раз, без монет ничего не выдаётся', () => {
  const p = join('Ivan_Petrov'); donMsg(p, { a: 'buy', id: 'crown' }); assert.ok(last(p).err && last(p).poor); assert.deepEqual(don(p.acc).acc, []);
  don(p.acc).vc = 2000; const c = priceOf(GOODS.find((g) => g.id === 'crown')); donMsg(p, { a: 'buy', id: 'crown' }); assert.equal(don(p.acc).vc, 2000 - c); donMsg(p, { a: 'buy', id: 'crown' }); assert.ok(last(p).err); assert.equal(don(p.acc).vc, 2000 - c);
  donMsg(p, { a: 'buy', id: 'halo' }); donMsg(p, { a: 'wear', on: ['crown', 'halo', 'wings', 'нет'] }); assert.deepEqual(don(p.acc).on, ['crown'], 'одна вещь на место и только своя');
  donMsg(p, { a: 'buy', id: 'cap' }); assert.ok(last(p).err, 'вещь из пропуска не продаётся'); donMsg(p, { a: 'buy', id: '__proto__' }); assert.ok(last(p).err);
});
test('набор выдаётся в профиль и только один раз', () => {
  const p = join('Oleg_Sidorov'); don(p.acc).vc = 1000; donMsg(p, { a: 'buy', id: 'start' }); assert.equal(p.acc.profile.cash, 26000); assert.equal(p.acc.profile.inv.medkit, 3); assert.equal(p.acc.profile.licenses.car, true); assert.equal(last(p).give.money, 25000);
  donMsg(p, { a: 'buy', id: 'start' }); assert.ok(last(p).err); assert.equal(don(p.acc).vc, 800);
});
test('VIP: срок складывается, при повышении пересчитывается, понизить нельзя', () => {
  const p = join('Anna_Volkova'), left = () => (don(p.acc).vip.until - Date.now()) / 864e5; don(p.acc).vc = 3000; donMsg(p, { a: 'buy', id: 'vip1' }); donMsg(p, { a: 'buy', id: 'vip1' }); assert.ok(Math.abs(left() - 60) < 0.01);
  donMsg(p, { a: 'buy', id: 'vip3' }); assert.equal(vipOf(p.acc), 3); assert.ok(Math.abs(left() - (30 + 60 * VIP[1].vc / VIP[3].vc)) < 0.01); donMsg(p, { a: 'buy', id: 'vip2' }); assert.ok(last(p).err);
  don(p.acc).vip.until = Date.now() - 1; assert.equal(vipOf(p.acc), 0); assert.equal(stateOf(p.acc).pay, 1);
});
test('гараж: цена с сервера, чужие машины из сохранения не появляются', () => {
  const p = join('Petr_Ivanov', { cash: 5000, bank: 10000 }); carMsg(p, { a: 'buy', m: 'vaz2107', c: '#111111' }); assert.equal(p.acc.profile.cash, 0); assert.equal(p.acc.profile.bank, 6000); assert.equal(last(p).cash, -5000);
  carMsg(p, { a: 'buy', m: 'm5f90' }); assert.ok(last(p).err); for (const m of ['m5gold', 'police', 'constructor', 'rhino']) { carMsg(p, { a: 'buy', m }); assert.ok(last(p).err, m); }
  const c = p.acc.profile.cars[0]; mergeCars(p.acc, [{ ...c, fuel: 12.34, model: 'm5f90', color: 'x' }, { id: 99, model: 'm5f90' }]); assert.equal(p.acc.profile.cars.length, 1); assert.equal(c.model, 'vaz2107'); assert.equal(c.fuel, 12.3);
  carMsg(p, { a: 'sell', id: c.id }); assert.equal(p.acc.profile.cash, 4500); carMsg(p, { a: 'sell', id: c.id }); assert.ok(last(p).err);
  don(p.acc).vc = 5000; donMsg(p, { a: 'buy', id: 'hotrina' }); carMsg(p, { a: 'sell', id: p.acc.profile.cars[0].id }); assert.ok(last(p).err, 'эксклюзив не продаётся за деньги');
  p.acc.profile.cash = 1e7; for (let i = 0; i < 20; i++) carMsg(p, { a: 'buy', m: 'vaz2107' }); assert.equal(p.acc.profile.cars.length, SLOTS); donMsg(p, { a: 'buy', id: 'slots' }); carMsg(p, { a: 'buy', m: 'vaz2107' }); assert.equal(p.acc.profile.cars.length, SLOTS + 1);
});
test('машины прежних сохранений получают номера', () => { const p = join('Old_Player', { cars: [{ model: 'sedan', color: '#fff', fuel: 5 }, { model: 'm5f90' }, null] }); assert.deepEqual(p.acc.profile.cars.map((c) => c.id), [1, 2]); });
test('пропуск: уровень по опыту, награда один раз, Premium отдельно', () => {
  const p = join('Pass_Player'), d = don(p.acc); donMsg(p, { a: 'claim', n: 1 }); assert.ok(last(p).err); d.bp.xp = PASS.need * 30; donMsg(p, { a: 'claim', n: 1 }); assert.equal(p.acc.profile.cash, 2000); donMsg(p, { a: 'claim', n: 1 }); assert.ok(last(p).err);
  donMsg(p, { a: 'claim', n: 30, p: 1 }); assert.ok(last(p).err); d.vc = PASS.vc; donMsg(p, { a: 'buy', id: 'pass' }); donMsg(p, { a: 'claim', n: 30, p: 1 }); assert.equal(p.acc.profile.cars[0].model, 'gold07'); donMsg(p, { a: 'claim', n: 31 }); assert.ok(last(p).err); assert.ok(d.vc === 0);
  d.bp.xp = 0; for (let i = 0; i < 5; i++) donMsg(p, { a: 'task' }); assert.equal(d.bp.xp, 300, 'не больше трёх заданий в день');
});
test('промокод: один раз на аккаунт, конечное число активаций', async () => {
  const a = join('Promo_One'), b = join('Promo_Two'); await donCmd(a, 'promo', ['НОВЫЙГОД', '50', '1', '7']); donMsg(a, { a: 'promo', code: ' новыйгод ' }); assert.equal(don(a.acc).vc, 50); donMsg(a, { a: 'promo', code: 'НОВЫЙГОД' }); assert.ok(last(a).err); donMsg(b, { a: 'promo', code: 'НОВЫЙГОД' }); assert.ok(last(b).err); donMsg(b, { a: 'promo', code: 'constructor' }); assert.ok(last(b).err);
  donMsg(b, { a: 'promo', code: 'VEXORIUM' }); assert.equal(don(b.acc).vc, 100); assert.equal(b.acc.profile.cash, 6000);
});
test('смена ника: дом и вещи остаются, прежний ник занят и ведёт к аккаунту', async () => {
  const p = [...players.values()].find((q) => q.name === 'Ivan_Petrov'), d = don(p.acc); d.vc = 1000; for (const n of ['Anna_Volkova', 'Main_Admin', 'плохой']) { donMsg(p, { a: 'nick', name: n }); await wait(); assert.ok(last(p).err, n); }
  donMsg(p, { a: 'nick', name: 'Ivan_Sokolov' }); await wait(); assert.equal(p.name, 'Ivan_Sokolov'); assert.equal(houses[7], 'Ivan_Sokolov'); assert.equal(accs.get('ivan_petrov').moved, 'Ivan_Sokolov'); assert.equal(await getAcc('Ivan_Petrov'), p.acc); assert.equal(d.vc, 850);
  const q = join('Other_Player'); don(q.acc).vc = 500; donMsg(q, { a: 'nick', name: 'Ivan_Petrov' }); await wait(); assert.ok(last(q).err, 'чужой прежний ник'); donMsg(p, { a: 'nick', name: 'Ivan_Petrov' }); await wait(); assert.equal(await getAcc('Ivan_Sokolov'), p.acc);
});
test('монеты за час игры только тем, кто двигается', () => { const a = join('Move_Player'), b = join('Stand_Player'); for (let i = 0; i < 62; i++) { a.x += 5; minute(); } assert.equal(don(a.acc).vc, 5); assert.equal(don(a.acc).bp.xp, 610); assert.equal(don(b.acc).vc, 0); });
