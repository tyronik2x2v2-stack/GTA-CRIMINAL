// Город: бизнесы, достижения и рейтинг. Владельцы, касса и счёт достижений живут на сервере; игра только показывает.
import { readFile } from 'node:fs/promises';
import { ownCars, don, vipOf } from './donate.js';

const HOUR = 3600e3, DAY = 24 * HOUR;
let ctx = null, B = [], dirty = false;
import { stProxy } from './db.js';
const _fb = {};
const S = stProxy(() => ctx?.st?.('city') || _fb); // состояние текущего мира (fallback — одиночный режим в тестах)
const int = (v, lo, hi, d = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.floor(Number(v)))) : d);
const has = (o, k) => Object.hasOwn(o, k), touch = () => { dirty = true; }, save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc), commit = (acc) => { dirty = true; flush(); save(acc); }, same = (a, b) => !!a && !!b && ctx.key(a) === ctx.key(b);

// ---------- бизнесы ----------
export const TYPES = {
  shop: { price: 120000, hour: 3500 }, gas: { price: 240000, hour: 6500 }, gunshop: { price: 350000, hour: 9000 }, tuning: { price: 500000, hour: 12500 }, dealer: { price: 800000, hour: 19000 },
  food: { price: 90000, hour: 2600 }, bar: { price: 110000, hour: 3200 }, clothes: { price: 70000, hour: 2100 },
  service: { price: 200000, hour: 5400 }, rental: { price: 160000, hour: 4400 }, casino: { price: 600000, hour: 16000 }, market: { price: 900000, hour: 24000 }, warehouse: { price: 300000, hour: 8000 },
};
// налоги как в Arizona: бизнес платит долю цены каждый час; долг больше 30% цены — конфискация
export const TAX_HOUR = 0.0006, TAX_CAP = 0.3;
export const taxOf = (b) => TYPES[b.t].price * TAX_HOUR;
export const LEVELS = [{ up: 0, k: 1, stock: 12 }, { up: 0.4, k: 1.25, stock: 16 }, { up: 0.7, k: 1.5, stock: 20 }, { up: 1.1, k: 1.8, stock: 24 }];
export const BIZ_MAX = 2, STOCK_COST = 0.2, SELL_BACK = 0.6, SALE_SHARE = 0.1;
const incomeOf = (b, s) => Math.round(TYPES[b.t].hour * LEVELS[s?.lv || 0].k);
const worth = (b, s) => { let v = TYPES[b.t].price; for (let i = 1; i <= (s?.lv || 0); i++) v += TYPES[b.t].price * LEVELS[i].up; return Math.round(v); };
// доход копится, пока есть товар: считается в момент обращения
export function settle(b, now = Date.now()) {
  const s = S.biz[b.id]; if (!s) return null; const elH = Math.max(0, (now - s.at) / HOUR), h = Math.min(elH, s.stock);
  s.cash += h * incomeOf(b, s); s.stock -= h;
  const tax = Math.min(elH, 720) * taxOf(b); // налог капает по полному времени (не дольше 30 дней за раз), сначала платится из кассы
  if (tax > 0) { const paid = Math.min(Math.max(0, s.cash), tax); s.cash -= paid; s.tax = (s.tax || 0) + (tax - paid); }
  s.at = now; return s;
}
const mine = (acc) => B.filter((b) => same(S.biz[b.id]?.o, acc.name));
const owners = () => Object.fromEntries(Object.entries(S.biz).map(([id, s]) => [id, s.o]));
const refill = (b, s) => Math.round(Math.max(0, LEVELS[s.lv].stock - s.stock) * incomeOf(b, s) * STOCK_COST);
const pubBiz = (b, acc) => { const own = same(S.biz[b.id]?.o, acc.name), s = own ? settle(b) : S.biz[b.id], o = { id: b.id, t: b.t, name: b.name, x: b.x, z: b.z, price: TYPES[b.t].price, hour: incomeOf(b, s), lv: s?.lv || 0, o: s?.o || null }; if (own) Object.assign(o, { mine: 1, cash: Math.floor(s.cash), stock: +s.stock.toFixed(2), max: LEVELS[s.lv].stock, fill: refill(b, s), up: s.lv < 3 ? Math.round(TYPES[b.t].price * LEVELS[s.lv + 1].up) : 0, next: s.lv < 3 ? Math.round(TYPES[b.t].hour * LEVELS[s.lv + 1].k) : 0, back: Math.round(worth(b, s) * SELL_BACK), total: s.total || 0, sales: s.sales || 0, tax: Math.floor(s.tax || 0), taxHour: Math.round(taxOf(b)), taxMax: Math.round(TYPES[b.t].price * TAX_CAP) }); return o; };

// ---------- деньги ----------
const have = (acc) => (Number(acc.profile.cash) || 0) + (Number(acc.profile.bank) || 0);
// списать: сначала наличные, потом счёт
function take(p, sum) { const pr = p.acc.profile, c = Math.min(Number(pr.cash) || 0, sum), b = sum - c; pr.cash -= c; pr.bank -= b; return { cash: -c, bank: -b }; }
const send = (p, m) => ctx.send(p, { t: 'city', ...m }), fail = (p, err) => send(p, { err });

function confiscate(b, s) { // государство забирает бизнес за неуплату налогов (как в Arizona), владельцу — 60% стоимости и касса
  const refund = Math.round(worth(b, s) * SELL_BACK) + Math.floor(s.cash || 0);
  delete S.biz[b.id]; touch(); flush();
  ctx.broadcast({ t: 'city', a: 'own', id: b.id, o: null });
  const text = `Государство конфисковало «${b.name}» за неуплату налогов. Выплачено $${refund.toLocaleString('ru-RU')}`;
  const p = [...ctx.players.values()].find((q) => same(q.name, s.o));
  if (p) { p.acc.profile.bank = (Number(p.acc.profile.bank) || 0) + refund; save(p.acc); p.moneyAt = Date.now(); send(p, { a: 'tax', text }); }
  else ctx.getAcc(s.o).then((a) => { if (a) { a.profile.bank = (Number(a.profile.bank) || 0) + refund; save(a); } }).catch(() => {});
}
function sale(b, acc, sum) { const s = S.biz[b.id]; if (!s || same(s.o, acc.name)) return; settle(b); const n = sum * SALE_SHARE; s.cash += n; s.sales = Math.round((s.sales || 0) + n); touch(); }
// машины и тюнинг продаёт сервер, поэтому долю ближайшей точке начисляет тоже он
export function saleNear(p, t, sum) { let b = null, d = 200; for (const x of B) if (x.t === t) { const q = Math.hypot(p.x - x.x, p.z - x.z); if (q < d) { d = q; b = x; } } if (b && sum > 0) sale(b, p.acc, sum); }

function bizMsg(p, m) {
  const acc = p.acc, b = B.find((x) => x.id === m.id), list = (more = {}) => send(p, { a: 'biz', list: B.map((x) => pubBiz(x, acc)), max: BIZ_MAX, ...more });
  if (m.a === 'biz') return list(); if (!b) return fail(p, 'Бизнес не найден');
  if (m.a === 'sale') { // покупатель оставил деньги в точке: десятая часть — владельцу
    if (!['shop', 'gas', 'gunshop', 'food', 'bar', 'clothes', 'warehouse'].includes(b.t)) return; const now = Date.now(); if (now - (p.saleAt || 0) > 60000) { p.saleAt = now; p.saleSum = 0; } const sum = Math.min(int(m.sum, 0, 1e6), 3000 - p.saleSum); if (sum > 0) { p.saleSum += sum; sale(b, acc, sum); } return;
  }
  if (m.a === 'buy') {
    if (S.biz[b.id]) return fail(p, 'У этого бизнеса уже есть владелец'); if (mine(acc).length >= BIZ_MAX) return fail(p, `Можно владеть не больше чем ${BIZ_MAX} бизнесами`);
    if (Math.hypot(p.x - b.x, p.z - b.z) > 60) return fail(p, 'Подъедьте к бизнесу, чтобы оформить покупку'); const price = TYPES[b.t].price; if (have(acc) < price) return fail(p, `Недостаточно денег. Нужно $${price}`);
    const d = take(p, price); S.biz[b.id] = { o: acc.name, lv: 0, cash: 0, stock: 4, at: Date.now(), total: 0 }; commit(acc); ctx.broadcast({ t: 'city', a: 'own', id: b.id, o: acc.name }); list({ ok: `${b.name} теперь ваш. Закажите товар, чтобы шёл доход`, ...d }); checkAch(p); return;
  }
  if (!same(S.biz[b.id]?.o, acc.name)) return fail(p, 'Это не ваш бизнес'); const s = settle(b);
  if ((s.tax || 0) > TYPES[b.t].price * TAX_CAP) { const rf = Math.round(worth(b, s) * SELL_BACK) + Math.floor(s.cash || 0); confiscate(b, s); return list({ err: `«${b.name}» конфисковали за неуплату налогов. Выплачено $${rf.toLocaleString('ru-RU')}` }); }
  if (m.a === 'taxpay') { const due = Math.floor(s.tax || 0); if (due < 1) return fail(p, 'Долга по налогу нет'); const pay = Math.min(due, Math.floor(have(acc))); if (pay < 1) return fail(p, 'Не хватает денег на оплату налога'); const d = take(p, pay); s.tax -= pay; commit(acc); return list({ ok: `Налог оплачен: $${pay}. Долг по налогу: $${Math.floor(s.tax)}`, ...d }); }
  if (m.a === 'take') { const n = Math.floor(s.cash); if (n < 1) return fail(p, 'В кассе пусто'); s.cash -= n; s.total = (s.total || 0) + n; acc.profile.bank = (Number(acc.profile.bank) || 0) + n; commit(acc); list({ ok: `Доход переведён на счёт: $${n}`, bank: n }); return; }
  if (m.a === 'stock') { const n = refill(b, s); if (n < 1) return fail(p, 'Склад уже полон'); if (have(acc) < n) return fail(p, `Недостаточно денег. Нужно $${n}`); const d = take(p, n); s.stock = LEVELS[s.lv].stock; commit(acc); list({ ok: 'Товар завезён, склад полон', ...d }); return; }
  if (m.a === 'up') { if (s.lv >= 3) return fail(p, 'Бизнес улучшен до предела'); const n = Math.round(TYPES[b.t].price * LEVELS[s.lv + 1].up); if (have(acc) < n) return fail(p, `Недостаточно денег. Нужно $${n}`); const d = take(p, n); s.lv++; commit(acc); list({ ok: `Уровень бизнеса: ${s.lv}`, ...d }); return; }
  if (m.a === 'sell') { const n = Math.round(worth(b, s) * SELL_BACK) + Math.floor(s.cash); delete S.biz[b.id]; acc.profile.bank = (Number(acc.profile.bank) || 0) + n; commit(acc); ctx.broadcast({ t: 'city', a: 'own', id: b.id, o: null }); list({ ok: `Бизнес продан: $${n} на счёт`, bank: n }); }
}

// ---------- достижения: сервер смотрит в профиль и сам выдаёт награду ----------
const J = (pr) => pr.jobStats || {};
export const ACH = [
  ['h1', 'Новосёл', 'Провести в городе 1 час', 60, (a) => a.profile.playedMin, 5, 1000], ['h10', 'Местный', 'Провести в городе 10 часов', 600, (a) => a.profile.playedMin, 15, 5000], ['h100', 'Легенда города', 'Провести в городе 100 часов', 6000, (a) => a.profile.playedMin, 100, 50000],
  ['l3', 'Первые шаги', 'Получить 3 уровень', 3, (a) => a.profile.level, 5, 1000], ['l10', 'Уважаемый человек', 'Получить 10 уровень', 10, (a) => a.profile.level, 25, 10000], ['l25', 'Авторитет', 'Получить 25 уровень', 25, (a) => a.profile.level, 80, 40000],
  ['j10', 'Работяга', 'Выполнить 10 рабочих заказов', 10, (a) => J(a.profile).done, 5, 1000], ['j100', 'Передовик', 'Выполнить 100 рабочих заказов', 100, (a) => J(a.profile).done, 30, 10000], ['j1000', 'Герой труда', 'Выполнить 1000 рабочих заказов', 1000, (a) => J(a.profile).done, 100, 60000],
  ['c1', 'Свои колёса', 'Купить первую машину', 1, (a) => ownCars(a), 5, 1500], ['c5', 'Коллекционер', 'Держать в гараже 5 машин', 5, (a) => ownCars(a), 25, 10000], ['t1', 'Пимп май райд', 'Поставить гоночный двигатель', 1, (a) => (a.profile.cars || []).filter((c) => c.tn?.e === 3).length, 15, 5000],
  ['home', 'Домовладелец', 'Купить дом', 1, (a) => (a.profile.house != null ? 1 : 0), 15, 5000], ['biz', 'Предприниматель', 'Купить бизнес', 1, (a) => mine(a).length, 20, 10000], ['m1', 'Миллионер', 'Накопить $1 000 000', 1e6, have, 50, 0], ['m10', 'Олигарх', 'Накопить $10 000 000', 1e7, have, 150, 0],
  ['d1', 'Дуэлянт', 'Победить в дуэли', 1, (a) => a.profile.duelWins, 5, 1000], ['d25', 'Гладиатор', 'Победить в 25 дуэлях', 25, (a) => a.profile.duelWins, 40, 20000], ['g5', 'Захватчик', 'Захватить 5 территорий', 5, (a) => a.profile.turfs, 30, 15000], ['bp', 'Сезон закрыт', 'Открыть 30 уровень VX PASS', 15000, (a) => don(a).bp.xp, 50, 20000],
].map(([id, name, d, need, val, vc, money]) => ({ id, name, d, need, val, vc, money }));
export function checkAch(p) {
  const acc = p.acc, got = (acc.ach ||= {}); let money = 0;
  for (const a of ACH) if (!got[a.id] && (Number(a.val(acc)) || 0) >= a.need) { got[a.id] = Date.now(); don(acc).vc += a.vc; acc.profile.bank = (Number(acc.profile.bank) || 0) + a.money; money += a.money; send(p, { a: 'ach', got: { name: a.name, d: a.d, vc: a.vc, money: a.money }, bank: a.money }); }
  if (money) p.moneyAt = Date.now(); if (money || p.achN !== Object.keys(got).length) { p.achN = Object.keys(got).length; save(acc); ctx.push(p); }
}
const achList = (acc) => ACH.map((a) => ({ id: a.id, name: a.name, d: a.d, need: a.need, n: Math.min(a.need, Math.floor(Number(a.val(acc)) || 0)), vc: a.vc, money: a.money, at: acc.ach?.[a.id] || 0 }));

// ---------- рейтинг: лучшие двадцать в каждом списке ----------
export const TOPS = { money: ['Богатейшие', have], hours: ['В игре', (a) => Math.floor((a.profile.playedMin || 0) / 60)], level: ['Уровень', (a) => a.profile.level], duel: ['Дуэли', (a) => a.profile.duelWins], ach: ['Достижения', (a) => Object.keys(a.ach || {}).length], pass: ['VX PASS', (a) => Math.min(30, Math.floor((a.don?.bp?.xp || 0) / 500))] };
export function rank(acc) {
  for (const [k, [, val]] of Object.entries(TOPS)) {
    const l = (S.top[k] ||= []), i = l.findIndex((r) => same(r.n, acc.name)), v = acc.admin > 0 && k === 'money' || acc.ban?.until > Date.now() ? 0 : Math.floor(Number(val(acc)) || 0);
    if (i >= 0) l.splice(i, 1); if (v > 0) { l.push({ n: acc.name, v, l: vipOf(acc) || undefined }); l.sort((a, b) => b.v - a.v); l.length = Math.min(l.length, 20); }
  } touch();
}

// ---------- общее ----------
export async function initCity(c) {
  ctx = c; // { db, players, send, broadcast, sys, key, getAcc, push }
  B = JSON.parse(await readFile(new URL('./places.json', import.meta.url), 'utf8')); Object.assign(S, (await c.db.getKV('city')) || {}); S.biz ||= {}; S.top ||= {};
  for (const id of Object.keys(S.biz)) if (!B.some((b) => b.id === id)) delete S.biz[id];
  setInterval(() => { for (const p of ctx.players.values()) { checkAch(p); rank(p.acc); } }, 60000).unref(); setInterval(flush, 20000).unref(); setInterval(() => idle().catch((e) => console.error('city', e)), 6 * HOUR).unref(); setTimeout(() => idle().catch(() => {}), 60000).unref();
}
export const flush = () => { if (dirty) { dirty = false; ctx.db.putKV('city', S); } };
// владелец не заходил месяц — бизнес снова продаётся
async function idle() { for (const b of B) { const s = S.biz[b.id]; if (!s) continue; settle(b); if ((s.tax || 0) > TYPES[b.t].price * TAX_CAP) { confiscate(b, s); continue; } const a = await ctx.getAcc(s.o); if (a && Date.now() - (a.lastSeen || a.created || Date.now()) < 30 * DAY) continue; delete S.biz[b.id]; touch(); ctx.broadcast({ t: 'city', a: 'own', id: b.id, o: null }); } touch(); }
export const cityState = () => ({ biz: owners() });
export function renamed(old, name) { for (const s of Object.values(S.biz)) if (same(s.o, old)) s.o = name; for (const l of Object.values(S.top)) for (const r of l) if (same(r.n, old)) r.n = name; touch(); }
export function cityMsg(p, m) {
  if (m.b === 'biz') { bizMsg(p, m); return; }
  if (m.a === 'ach') { checkAch(p); send(p, { a: 'ach', list: achList(p.acc) }); return; }
  if (m.a === 'top') { rank(p.acc); send(p, { a: 'top', tops: Object.fromEntries(Object.entries(TOPS).map(([k, [name]]) => [k, { name, list: S.top[k] || [] }])) }); }
}
