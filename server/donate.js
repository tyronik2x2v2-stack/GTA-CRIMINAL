// Донат: VX Coins, VIP, эксклюзивы, VX PASS, промокоды и личный транспорт. Всё хранится в аккаунте на сервере
// (acc.don и profile.cars) и меняется только здесь: из сохранения игры берутся разве что литры в баке.
import { shielded } from './shield.js';
import { readFile } from 'node:fs/promises';
import { cleanTune, tuneBill, tuneStr, randomPlate, PLATE_RE } from './tunes.js';
import { DAY, VIP, VIP_DAYS, HOUR_VC, SLOTS, SLOTS_MAX, GOODS, PASS, REWARDS } from './goods.js';

let ctx = null, PRICE = {};
import { stProxy } from './db.js';
const _fbP = {}, _fbPl = {};
const promos = stProxy(() => ctx?.st?.('promos') || _fbP), plates = stProxy(() => ctx?.st?.('plates') || _fbPl); // текущего мира
const BY_ID = new Map(GOODS.map((g) => [g.id, g])), SKIN = new Map(GOODS.filter((g) => g.k === 'skin').map((g) => [g.s, g])), CAR = new Map(GOODS.filter((g) => g.k === 'car').map((g) => [g.m, g]));
const int = (v, lo, hi, d = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.floor(Number(v)))) : d);
const CODE = /^[A-ZА-ЯЁ0-9_-]{3,20}$/, codeOf = (v) => String(v || '').trim().toUpperCase().slice(0, 24);
const URL_PAY = /^https:\/\//i.test(process.env.DONATE_URL || '') ? process.env.DONATE_URL.trim() : '';

export async function initDonate(c) {
  ctx = c; // { db, players, send, sys, broadcast, toAdmins, key, findP, takeRate, getAcc, nameRe, reserved, houses }
  PRICE = JSON.parse(await readFile(new URL('./cars.json', import.meta.url), 'utf8'));
  Object.assign(promos, (await c.db.getKV('promos')) || { VEXORIUM: { vc: 100, money: 5000, left: 1e6, until: 0, used: 0, by: 'старт' } });
  Object.assign(plates, (await c.db.getKV('plates')) || {}); // номер → чей
  setInterval(minute, 60000).unref();
  setInterval(savePlates, 20000).unref();
}

// ---------- состояние ----------
const season = (now = Date.now()) => Math.max(1, Math.floor((now - PASS.start) / (PASS.days * DAY)) + 1);
const seasonEnd = (n) => PASS.start + n * PASS.days * DAY;
export function don(acc) {
  const d = (acc.don ||= {});
  d.vc = int(d.vc, 0, 1e9); d.skins ||= []; d.acc ||= []; d.on ||= []; d.once ||= []; d.codes ||= []; d.log ||= []; d.slots = int(d.slots, 0, SLOTS_MAX - SLOTS);
  const s = season(); if (d.bp?.s !== s) d.bp = { s, xp: 0, prem: false, got: [], gotp: [] };
  return d;
}
export const vipOf = (acc) => (acc.don?.vip && acc.don.vip.until > Date.now() ? acc.don.vip.l : 0);
export const slotsOf = (acc) => Math.min(SLOTS_MAX, SLOTS + don(acc).slots) + (VIP[vipOf(acc)]?.slots || 0);
const levelOf = (bp) => Math.min(REWARDS.length, Math.floor(bp.xp / PASS.need));
const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc);
const note = (d, what, vc = 0) => { d.log.unshift({ at: Date.now(), what: String(what).slice(0, 60), vc }); d.log.length = Math.min(d.log.length, 20); };
export function stateOf(acc) {
  const d = don(acc), l = vipOf(acc), v = VIP[l];
  return { vc: d.vc, vip: l, until: l ? d.vip.until : 0, pay: v?.pay || 1, off: v?.off || 0, slots: slotsOf(acc), skins: d.skins, acc: d.acc, on: d.on, once: d.once, log: d.log,
    bp: { s: d.bp.s, xp: d.bp.xp, lvl: levelOf(d.bp), prem: d.bp.prem, got: d.bp.got, gotp: d.bp.gotp, end: seasonEnd(d.bp.s) } };
}
export const push = (p, more = {}) => ctx.send(p, { t: 'don', s: stateOf(p.acc), ...more });
const fail = (p, err) => ctx.send(p, { t: 'don', err });
// что видят другие: значок VIP и надетые вещи
const isNew = (acc) => (shielded(acc) ? 1 : undefined);
export const lookOf = (acc) => ({ nb: isNew(acc), mt: acc.mt?.n ? 1 : undefined, fm: ctx.tagOf?.(acc), vip: vipOf(acc) || undefined, on: acc.don?.on?.length ? acc.don.on : undefined });
export const showLook = (p) => { p.vip = vipOf(p.acc); ctx.broadcast({ t: 'look', id: p.id, nb: isNew(p.acc), mt: p.acc.mt?.n ? 1 : undefined, vip: p.vip, on: don(p.acc).on, fm: ctx.tagOf?.(p.acc) }, p.id); };

// ---------- скидки дня: три товара на 30% дешевле, у всех одинаковые ----------
function offers(now = Date.now()) {
  let h = Math.imul(Math.floor(now / DAY) + 77, 2654435761) >>> 0; const l = GOODS.filter((g) => g.vc && g.k !== 'srv'), out = [];
  while (out.length < 3) { h = (Math.imul(h ^ (h >>> 15), 2246822519) + 1013904223) >>> 0; out.push(l.splice(h % l.length, 1)[0].id); }
  return out;
}
export const priceOf = (g, now) => (offers(now).includes(g.id) ? Math.round(g.vc * 0.07) * 10 : g.vc);
const shop = () => ({ t: 'don', a: 'shop', goods: GOODS.map((g) => ({ ...g, give: undefined, was: g.vc && priceOf(g) !== g.vc ? g.vc : undefined, vc: g.vc && priceOf(g) })), vips: VIP.slice(1), days: VIP_DAYS, hour: HOUR_VC,
  pass: { vc: PASS.vc, need: PASS.need, min: PASS.min, task: PASS.task, name: PASS.names[new Date(PASS.start + (season() - 1) * PASS.days * DAY + 15 * DAY).getUTCMonth()], rewards: REWARDS }, url: URL_PAY, off: (Math.floor(Date.now() / DAY) + 1) * DAY });

// ---------- личный транспорт ----------
// у каждой машины свой номер: по нему сервер узнаёт её в сохранении и берёт оттуда только топливо
export function initCars(acc) {
  const pr = acc.profile; if (!Array.isArray(pr.cars)) pr.cars = [];
  pr.cars = pr.cars.filter((c) => c && typeof c.model === 'string').slice(0, 60);
  dropLent(acc); for (const c of pr.cars) { if (!Number.isInteger(c.id)) c.id = acc.carSeq = (acc.carSeq || 0) + 1; if (!PLATE_RE.test(c.pl || '')) c.pl = newPlate(acc); }
}
// номера не повторяются на всём сервере
let platesDirty = false;
function savePlates() { if (platesDirty) { platesDirty = false; ctx.db.putKV('plates', plates); } }
function newPlate(acc) { let pl; do pl = randomPlate(); while (Object.hasOwn(plates, pl)); plates[pl] = ctx.key(acc.name); platesDirty = true; return pl; }
const freePlate = (pl) => { if (pl && Object.hasOwn(plates, pl)) { delete plates[pl]; platesDirty = true; } };
// тюнинг машины, на которой едет игрок: берётся из гаража, а не из сообщения игры
export function lookCar(p, id, model) { const c = Number.isInteger(id) && (id > 1e6 ? ctx.famCar?.(p, id - 1e6, model) : p.acc.profile.cars?.find((x) => x.id === id && x.model === model)); return c ? { tn: tuneStr(c.tn) || undefined, pl: c.pl } : null; }
// состояние обслуживания: масло, колодки, шины, аккумулятор и пробег — отдельно от кузова,
// сервер проверяет каждое число и не даёт выйти за пределы новой детали
function cleanSvc(s) {
  if (!s || typeof s !== 'object') return null;
  const n = (v, d) => (Number.isFinite(+v) ? Math.max(0, Math.min(100, Math.round(+v))) : d);
  const out = { oil: n(s.oil, 100), pads: n(s.pads, 100), tyres: n(s.tyres, 100), batt: n(s.batt, 100), km: Number.isFinite(+s.km) ? Math.max(0, Math.min(2e6, Math.round(+s.km))) : 0 };
  return out.oil >= 100 && out.pads >= 100 && out.tyres >= 100 && out.batt >= 100 && out.km === 0 ? null : out;
}
export function mergeCars(acc, incoming) {
  const cars = acc.profile.cars || []; if (!Array.isArray(incoming)) return cars;
  const fuel = new Map(incoming.slice(0, 80).filter((c) => c && Number.isInteger(c.id)).map((c) => [c.id, c.fuel]));
  const svc = new Map(incoming.slice(0, 80).filter((c) => c && Number.isInteger(c.id)).map((c) => [c.id, c.svc]));
  for (const c of cars) {
    const f = Number(fuel.get(c.id)); if (fuel.get(c.id) != null && Number.isFinite(f)) c.fuel = Math.max(0, Math.min(400, Math.round(f * 10) / 10));
    const sv = cleanSvc(svc.get(c.id)); if (svc.has(c.id)) c.svc = sv || undefined;
  }
  return cars;
}
const addCar = (acc, model, color, more = {}) => { const c = { id: (acc.carSeq = (acc.carSeq || 0) + 1), model, color, fuel: null, pl: newPlate(acc), ...more }; acc.profile.cars.push(c); return c; };
// машина на время: место в гараже не занимает, продать и тюнинговать её нельзя, по истечении срока пропадает
export const lendCar = (acc, model, hours, color = '#d6172c') => addCar(acc, model, color, { vc: 1, until: Date.now() + hours * 36e5 });
export function dropLent(acc, now = Date.now()) { const l = acc.profile.cars || [], out = l.filter((c) => c.until && c.until < now); if (out.length) { acc.profile.cars = l.filter((c) => !out.includes(c)); for (const c of out) freePlate(c.pl); } return out; }
export const ownCars = (acc) => (acc.profile.cars || []).filter((c) => !c.until).length;
// рынок и семьи: машина уходит из гаража целиком и приходит с тем же номером и тюнингом
export const takeCar = (acc, id) => { const i = acc.profile.cars.findIndex((c) => c.id === id); return i < 0 ? null : acc.profile.cars.splice(i, 1)[0]; };
export const putCar = (acc, rec) => { const c = { ...rec, id: (acc.carSeq = (acc.carSeq || 0) + 1) }; if (c.pl) { plates[c.pl] = ctx.key(acc.name); platesDirty = true; } acc.profile.cars.push(c); return c; };
const COLOR = /^#[0-9a-f]{6}[cmp]?$/i;
export function carMsg(p, m) {
  const pr = p.acc.profile, bad = (err) => ctx.send(p, { t: 'cars', list: pr.cars, err });
  if (m.a === 'buy') {
    const model = String(m.m || '').slice(0, 10), price = Object.hasOwn(PRICE, model) ? PRICE[model] : 0;
    if (!(price > 0)) return bad('Эта машина не продаётся');
    if (ownCars(p.acc) >= slotsOf(p.acc)) return bad(`Гараж заполнен: ${ownCars(p.acc)} из ${slotsOf(p.acc)}. Продайте машину или расширьте гараж в донате`);
    const have = (Number(pr.cash) || 0) + (Number(pr.bank) || 0); if (have < price) return bad(`Недостаточно денег. Нужно $${price}`);
    const cash = Math.min(pr.cash, price), bank = price - cash; pr.cash -= cash; pr.bank -= bank;
    const c = addCar(p.acc, model, COLOR.test(m.c) ? m.c : '#8a8f96'); save(p.acc);
    ctx.send(p, { t: 'cars', list: pr.cars, add: c.id, cash: -cash, bank: -bank }); ctx.sale?.(p, 'dealer', price); return;
  }
  if (m.a === 'sell') {
    const i = pr.cars.findIndex((c) => c.id === m.id); if (i < 0) return bad('Машина не найдена');
    const c = pr.cars[i], price = Math.floor((PRICE[c.model] || 0) / 2); if (c.vc || CAR.has(c.model)) return bad('Эксклюзивную машину продать нельзя');
    pr.cars.splice(i, 1); pr.cash += price; freePlate(c.pl); save(p.acc);
    ctx.send(p, { t: 'cars', list: pr.cars, sold: c.model, cash: price, bank: 0 });
    return;
  }
  if (m.a === 'tune') {
    const c = pr.cars.find((x) => x.id === m.id); if (!c) return bad('Машина не найдена'); if (c.until) return bad('Эта машина выдана на время, тюнинг на неё не ставят');
    const color = COLOR.test(m.c) && (m.c[7] !== 'c' || c.color?.[7] === 'c') ? m.c : undefined, pl = m.pl === 'new' || PLATE_RE.test(m.pl || '') ? m.pl : undefined;
    if (m.pl && !pl) return bad('Неверный номер. Пример: A777AA77'); if (pl && pl !== 'new' && pl !== c.pl && Object.hasOwn(plates, pl)) return bad(`Номер ${pl} уже занят`);
    const want = { tn: m.tn ? cleanTune(m.tn) : c.tn, color, pl }, { sum, rows } = tuneBill(c.vc ? 0 : PRICE[c.model] || 0, c, want); if (!rows.length) return bad('Ничего не изменено');
    const have = (Number(pr.cash) || 0) + (Number(pr.bank) || 0); if (have < sum) return bad(`Недостаточно денег. Нужно $${sum}`);
    const cash = Math.min(pr.cash, sum), bank = sum - cash; pr.cash -= cash; pr.bank -= bank; c.tn = want.tn; if (color) c.color = color;
    if (pl && pl !== c.pl) { freePlate(c.pl); if (pl === 'new') c.pl = newPlate(p.acc); else { c.pl = pl; plates[pl] = ctx.key(p.acc.name); platesDirty = true; } }
    save(p.acc); ctx.send(p, { t: 'cars', list: pr.cars, tuned: c.id, cash: -cash, bank: -bank }); ctx.sale?.(p, 'tuning', sum);
  }
}

// ---------- выдача ----------
// деньги, вещи и лицензии лежат в профиле, который ведёт игра: пишем и туда, и сюда, чтобы следующее сохранение совпало
export function give(p, r) {
  const acc = p.acc, pr = acc.profile, d = don(acc), out = {};
  if (r.vc) d.vc += r.vc;
  if (r.money) { pr.cash = (Number(pr.cash) || 0) + r.money; out.money = r.money; }
  if (r.inv) { pr.inv = { ...pr.inv }; for (const [k, n] of Object.entries(r.inv)) pr.inv[k] = (Number(pr.inv[k]) || 0) + n; out.inv = r.inv; }
  if (r.lic) { pr.licenses = { ...pr.licenses }; for (const k of r.lic) pr.licenses[k] = true; out.lic = r.lic; }
  if (r.acc && !d.acc.includes(r.acc)) d.acc.push(r.acc);
  if (r.skin && !d.skins.includes(r.skin)) d.skins.push(r.skin);
  if (r.car) { const g = CAR.get(r.car); addCar(acc, r.car, r.color || null, { vc: 1, name: g?.name }); out.cars = pr.cars; }
  if (r.vip) addVip(acc, r.vip[0], r.vip[1]);
  return out;
}
// срок другого уровня пересчитывается по цене: 10 дней Silver — это меньше дней Platinum
function addVip(acc, l, days) {
  const d = don(acc), now = Date.now(), cur = vipOf(acc), left = cur ? d.vip.until - now : 0;
  d.vip = { l, until: now + days * DAY + Math.round(left * (cur && cur !== l ? VIP[cur].vc / VIP[l].vc : 1)) };
}
const names = (r) => [r.vc && `${r.vc} VC`, r.money && `$${r.money}`, r.vip && `VIP ${VIP[r.vip[0]].name} на ${r.vip[1]} дн.`].filter(Boolean).join(', ');

function buy(p, id) {
  const acc = p.acc, d = don(acc), pr = acc.profile;
  const pay = (vc, what) => { if (d.vc < vc) { ctx.send(p, { t: 'don', err: `Не хватает монет: нужно ${vc} VC, у вас ${d.vc}`, poor: 1 }); return false; } d.vc -= vc; note(d, what, -vc); return true; };
  if (/^vip[123]$/.test(id)) {
    const l = Number(id[3]), cur = vipOf(acc); if (cur > l) return fail(p, `У вас уже VIP ${VIP[cur].name}`);
    if (!pay(VIP[l].vc, `VIP ${VIP[l].name}`)) return; addVip(acc, l, VIP_DAYS); save(acc); showLook(p); push(p, { ok: `VIP ${VIP[l].name} активен` }); return;
  }
  if (id === 'pass') { if (d.bp.prem) return fail(p, 'VX PASS уже куплен'); if (!pay(PASS.vc, 'VX PASS Premium')) return; d.bp.prem = true; save(acc); push(p, { ok: 'VX PASS Premium открыт' }); return; }
  const g = BY_ID.get(id); if (!g || !g.vc || g.pass) return fail(p, 'Товар не найден');
  if (g.id === 'nick') return fail(p, 'Введите новый ник');
  if (g.k === 'skin' && d.skins.includes(g.s) || g.k === 'acc' && d.acc.includes(g.id) || g.once && d.once.includes(g.id)) return fail(p, 'Уже куплено');
  if (g.k === 'car' && pr.cars.length >= slotsOf(acc)) return fail(p, 'Гараж заполнен: продайте машину или купите места');
  if (g.id === 'slots' && SLOTS + d.slots >= SLOTS_MAX) return fail(p, 'Гараж уже наибольшего размера');
  if (g.id === 'lic' && pr.licenses?.car && pr.licenses?.gun) return fail(p, 'У вас уже есть все лицензии');
  if (!pay(priceOf(g), g.name)) return;
  let out = {};
  if (g.k === 'car') out = give(p, { car: g.m }); else if (g.k === 'skin') give(p, { skin: g.s }); else if (g.k === 'acc') give(p, { acc: g.id });
  else if (g.id === 'slots') d.slots += 2; else if (g.id === 'lic') out = give(p, { lic: ['car', 'gun'] }); else if (g.give) out = give(p, g.give);
  if (g.once) d.once.push(g.id);
  save(acc); console.log(`[донат] ${acc.name}: ${g.name}, осталось ${d.vc} VC`); push(p, { ok: `Куплено: ${g.name}`, id: g.id, give: out });
}

function wear(p, list) {
  const d = don(p.acc), slots = new Set(), on = [];
  for (const id of (Array.isArray(list) ? list : []).slice(0, 6)) { const g = BY_ID.get(id); if (g?.k === 'acc' && d.acc.includes(id) && !slots.has(g.slot)) { slots.add(g.slot); on.push(id); } }
  d.on = on; save(p.acc); showLook(p); push(p);
}

function claim(p, lvl, prem) {
  const d = don(p.acc), bp = d.bp, i = Number(lvl); if (!Number.isInteger(i) || i < 1 || i > levelOf(bp)) return fail(p, 'Уровень ещё не открыт');
  const list = prem ? bp.gotp : bp.got; if (prem && !bp.prem) return fail(p, 'Награда для владельцев VX PASS Premium'); if (list.includes(i)) return fail(p, 'Награда уже получена');
  const r = REWARDS[i - 1][prem ? 1 : 0]; if (r.car && p.acc.profile.cars.length >= slotsOf(p.acc)) return fail(p, 'Гараж заполнен: освободите место');
  list.push(i); const out = give(p, r); if (r.vc) note(d, `VX PASS, уровень ${i}`, r.vc); save(p.acc); push(p, { ok: `Награда за ${i} уровень получена`, give: out });
}

const promoRates = new Map();
function promo(p, code) {
  const c = codeOf(code), d = don(p.acc), pr = Object.hasOwn(promos, c) ? promos[c] : null;
  if (!ctx.takeRate(promoRates, p.ip + '|' + ctx.key(p.name), 6, 60000)) return fail(p, 'Слишком много попыток. Подождите минуту');
  if (!CODE.test(c) || !pr || pr.left <= 0 || pr.until && pr.until < Date.now()) return fail(p, 'Промокод не найден или закончился');
  if (d.codes.includes(c)) return fail(p, 'Вы уже активировали этот промокод');
  d.codes.push(c); if (d.codes.length > 200) d.codes.shift(); pr.left--; pr.used = (pr.used || 0) + 1; ctx.db.putKV('promos', promos);
  const r = { vc: pr.vc || 0, money: pr.money || 0, vip: pr.vip || null }, out = give(p, r); note(d, `Промокод ${c}`, r.vc); save(p.acc); if (r.vip) showLook(p);
  push(p, { ok: `Промокод принят: ${names(r)}`, give: out });
}

// ---------- смена ника: прежний ник остаётся указателем на аккаунт — его никто не займёт, войти можно и по нему ----------
async function rename(p, name) {
  const { db, key } = ctx, acc = p.acc, d = don(acc), old = acc.name, g = BY_ID.get('nick'); name = String(name || '').trim().slice(0, 32);
  if (p.renaming) return; if (!ctx.nameRe.test(name)) return fail(p, 'Ник должен быть в формате Имя_Фамилия латиницей'); if (key(name) === key(old)) return fail(p, 'Это ваш нынешний ник');
  if (d.vc < g.vc) return ctx.send(p, { t: 'don', err: `Не хватает монет: нужно ${g.vc} VC, у вас ${d.vc}`, poor: 1 });
  p.renaming = true;
  try {
    const busy = await db.getAccount(key(name)); if (ctx.reserved(key(name)) || busy && !(busy.moved && key(busy.moved) === key(old))) return fail(p, 'Этот ник занят');
    if (ctx.players.get(p.id) !== p || d.vc < g.vc) return;
    d.vc -= g.vc; note(d, `Ник: ${old} → ${name}`, -g.vc); acc.name = name; acc.profile.name = name; p.name = name;
    await db.putAccount(key(name), acc); await db.putAccount(key(old), { name: old, moved: name });
    let h = false; for (const [i, o] of Object.entries(ctx.houses)) if (o === old) { ctx.houses[i] = name; h = true; ctx.broadcast({ t: 'house', id: Number(i), owner: name }); } if (h) db.putKV('houses', ctx.houses);
    ctx.renamed?.(old, name); console.log(`[ник] ${old} → ${name}`); ctx.broadcast({ t: 'nick', id: p.id, name, old }); push(p, { ok: `Ваш новый ник: ${name}`, nick: name });
  } finally { p.renaming = false; }
}

export function donMsg(p, m) {
  switch (m.a) {
    case 'shop': ctx.send(p, shop()); push(p); break;
    case 'buy': buy(p, String(m.id || '').slice(0, 12)); break;
    case 'wear': wear(p, m.on); break;
    case 'claim': claim(p, m.n, !!m.p); break;
    case 'promo': promo(p, m.code); break;
    case 'nick': rename(p, m.name).catch((e) => { console.error('nick', e); fail(p, 'Не удалось сменить ник. Попробуйте позже'); }); break;
    case 'task': { // задание дня выполнено: не больше трёх в день
      const d = don(p.acc), day = Math.floor(Date.now() / DAY); if (d.day !== day) { d.day = day; d.tasks = 0; } if (d.tasks >= 3) return;
      d.tasks++; addXp(p, PASS.task); save(p.acc); push(p); break;
    }
  }
}

// ---------- опыт пропуска и монеты за игру: считаются минуты, в которые игрок двигался ----------
function addXp(p, n) { const d = don(p.acc), was = levelOf(d.bp); d.bp.xp = Math.min(PASS.need * REWARDS.length, d.bp.xp + Math.round(n * (VIP[vipOf(p.acc)]?.xp || 1))); if (levelOf(d.bp) > was) ctx.sys(p, `VX PASS: открыт ${levelOf(d.bp)} уровень. Заберите награду: /donate`, '#ffd43b'); }
export function minute() {
  for (const p of ctx.players.values()) {
    const at = `${Math.round(p.x)},${Math.round(p.z)}`, moved = p.minAt !== undefined && p.minAt !== at; p.minAt = at;
    if ((p.vip || 0) !== vipOf(p.acc)) { if (p.vip && !vipOf(p.acc)) ctx.sys(p, 'Срок VIP закончился. Продлить: /donate', '#ffd43b'); showLook(p); push(p); }
    if (!moved) continue;
    const d = don(p.acc); addXp(p, PASS.min); d.mins = (d.mins || 0) + 1; let ok;
    if (d.mins >= 60) { d.mins = 0; const n = VIP[vipOf(p.acc)]?.hour || HOUR_VC; d.vc += n; note(d, 'Час в игре', n); ok = `+${n} VC за час в игре`; }
    save(p.acc); if (ok || d.mins % 5 === 0) push(p, { ok });
  }
}

// ---------- команды администрации ----------
export const DON_HELP = '/givevc [id или ник] [монеты] · /setvip [id или ник] [0-3] [дней] · /promo [код] [монеты] [активаций] [дней, 0 = всегда] [$] · /promos · /delpromo [код]';
export async function donCmd(p, c, a) {
  const { sys, findP, getAcc, toAdmins } = ctx, no = (t) => sys(p, t, '#ff6b6b');
  if (c === 'promos') { const l = Object.entries(promos); sys(p, l.length ? l.slice(-25).map(([k, v]) => `${k}: ${names(v)}, осталось ${v.left}, активаций ${v.used || 0}${v.until ? ', до ' + new Date(v.until).toLocaleDateString('ru-RU') : ''}`).join(' · ') : 'Промокодов нет'); return; }
  if (c === 'delpromo') { const k = codeOf(a[0]); if (!Object.hasOwn(promos, k)) return no('Такого промокода нет'); delete promos[k]; ctx.db.putKV('promos', promos); sys(p, `Промокод ${k} удалён`); return; }
  if (c === 'promo') {
    const k = codeOf(a[0]), vc = int(a[1], 0, 1e6, 0), left = int(a[2], 1, 1e6, 1), days = int(a[3], 0, 3650, 0), money = int(a[4], 0, 1e7, 0); if (!CODE.test(k) || !vc && !money) return no('Формат: /promo НОВЫЙГОД 100 50 7 [$]');
    promos[k] = { vc, money, left, until: days ? Date.now() + days * DAY : 0, used: 0, by: p.name }; ctx.db.putKV('promos', promos); toAdmins(`[A] ${p.name} создал промокод ${k}: ${names(promos[k])}, активаций ${left}`, '#ffa8a8'); return;
  }
  const t = findP(a[0]), acc = t ? t.acc : await getAcc(a[0] || ''); if (!acc) return no('Аккаунт не найден');
  const d = don(acc);
  if (c === 'givevc') {
    const n = int(a[1], -1e6, 1e6, 0); if (!n) return no('Формат: /givevc [id или ник] [монеты]'); d.vc = Math.max(0, d.vc + n); note(d, n > 0 ? 'Пополнение' : 'Списание', n); save(acc);
    toAdmins(`[A] ${p.name} выдал ${n} VC игроку ${acc.name} (всего ${d.vc})`, '#ffa8a8'); if (t) push(t, { ok: n > 0 ? `На счёт зачислено ${n} VC` : undefined }); return;
  }
  const l = int(a[1], 0, 3, 0), days = int(a[2], 1, 3650, VIP_DAYS); if (l) addVip(acc, l, days); else d.vip = null; note(d, l ? `VIP ${VIP[l].name}` : 'VIP снят'); save(acc);
  toAdmins(`[A] ${p.name}: VIP ${l ? VIP[l].name + ' на ' + days + ' дн.' : 'снят'} — ${acc.name}`, '#ffa8a8'); if (t) { showLook(t); push(t, { ok: l ? `VIP ${VIP[l].name} активен` : undefined }); }
}

// чужой эксклюзивный скин надеть нельзя
export const skinAllowed = (acc, s) => !SKIN.has(s) || !!acc.don?.skins?.includes(s);
export const vipSay = (p, text) => { if (!vipOf(p.acc)) return false; for (const q of ctx.players.values()) if (vipOf(q.acc)) ctx.send(q, { t: 'chat', id: p.id, name: p.name, k: 'vip', text, l: vipOf(p.acc) }); return true; };
