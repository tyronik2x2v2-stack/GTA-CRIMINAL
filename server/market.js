// Рынок игроков: машины и вещи. Выставленное сразу уходит с продавца на сервер, поэтому продать одно и то же дважды нельзя.
import { putCar, takeCar, slotsOf } from './donate.js';

const DAY = 864e5;
export const FEE = 0.05, MAX_LOTS = 6, LIFE = 7 * DAY, ITEM_MAX = 50;
// вещи и потолок цены за штуку: втрое дороже магазина
export const ITEM_PRICE = { burger: 40, water: 15, medkit: 250, repair: 400, canister: 120, lockpick: 150, bottle: 3, mandarin: 20, sparkler: 60, salut: 500 };
let ctx = null;
import { stProxy } from './db.js';
const _fb = {};
const S = stProxy(() => ctx?.st?.('market') || _fb); // лоты текущего мира
const int = (v) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : 0), has = (o, k) => Object.hasOwn(o, k), k = (n) => ctx.key(n);
const save = (acc) => ctx.db.putAccount(k(acc.name), acc), commit = () => ctx.db.putKV('market', S), send = (p, m) => ctx.send(p, { t: 'market', ...m }), fail = (p, err) => send(p, { err });
const money = (acc) => (Number(acc.profile.cash) || 0) + (Number(acc.profile.bank) || 0), rub = (n) => '$' + Number(n).toLocaleString('ru-RU');
const mine = (p, l) => k(l.seller) === k(p.name), online = (name) => [...ctx.players.values()].find((q) => k(q.name) === k(name));
const pub = (p, l) => ({ id: l.id, seller: l.seller, k: l.k, it: l.it, n: l.n, car: l.car && { model: l.car.model, color: l.car.color, tn: l.car.tn, pl: l.car.pl }, price: l.price, till: l.at + LIFE, mine: mine(p, l) || undefined });
const list = (p, more = {}) => send(p, { a: 'list', lots: S.lots.filter((l) => mine(p, l) || Date.now() < l.at + LIFE).sort((a, b) => b.at - a.at).slice(0, 300).map((l) => pub(p, l)), max: MAX_LOTS, fee: FEE, ...more });
const addInv = (p, it, n) => { const pr = p.acc.profile; pr.inv = { ...pr.inv, [it]: Math.max(0, int(pr.inv?.[it]) + n) }; p.invAt = Date.now(); return { [it]: n }; };

export async function initMarket(c) { ctx = c; Object.assign(S, (await c.db.getKV('market')) || {}); S.lots ||= []; S.due ||= {}; S.seq ||= 0; } // { db, players, send, key }
// деньги за проданное, пока игрока не было: зачисляются при входе
export function marketJoin(acc) { const d = S.due[k(acc.name)]; if (!d) return []; delete S.due[k(acc.name)]; acc.profile.bank = (Number(acc.profile.bank) || 0) + d.reduce((s, x) => s + x.sum, 0); commit(); save(acc); return d.map((x) => x.text); }
export function marketRenamed(old, name) { for (const l of S.lots) if (k(l.seller) === k(old)) l.seller = name; if (S.due[k(old)]) { S.due[k(name)] = S.due[k(old)]; delete S.due[k(old)]; } commit(); }
function payTo(name, sum, text) {
  const q = online(name); if (!q) { (S.due[k(name)] ||= []).push({ sum, text }); return; }
  q.acc.profile.bank = (Number(q.acc.profile.bank) || 0) + sum; q.moneyAt = Date.now(); save(q.acc); send(q, { bank: sum, ok: text, sold: 1 });
}
export function marketMsg(p, m) {
  const acc = p.acc, pr = acc.profile; if (m.a === 'list') return list(p);
  if (m.a === 'sell') {
    if (S.lots.filter((l) => mine(p, l)).length >= MAX_LOTS) return fail(p, `Не больше ${MAX_LOTS} объявлений сразу`); const price = int(m.price); if (price < 1 || price > 5e7) return fail(p, 'Цена: от $1 до $50 000 000'); const lot = { id: 0, seller: acc.name, price, at: Date.now() };
    if (m.k === 'car') { const c = pr.cars?.find((x) => x.id === m.id); if (!c) return fail(p, 'Машина не найдена'); if (c.vc) return fail(p, 'Эксклюзивную машину продать нельзя'); lot.k = 'car'; lot.car = takeCar(acc, c.id); }
    else { const it = String(m.it || ''), n = int(m.n); if (!has(ITEM_PRICE, it) || n < 1 || n > ITEM_MAX) return fail(p, `За раз можно выставить от 1 до ${ITEM_MAX} штук`); if (int(pr.inv?.[it]) < n) return fail(p, 'Столько у вас нет'); if (price > ITEM_PRICE[it] * 3 * n) return fail(p, `Слишком дорого: не больше ${rub(ITEM_PRICE[it] * 3 * n)} за всё`); lot.k = 'item'; lot.it = it; lot.n = n; lot.inv = addInv(p, it, -n); }
    const inv = lot.inv; delete lot.inv; lot.id = ++S.seq; S.lots.push(lot); commit(); save(acc); return list(p, { ok: 'Объявление на рынке', inv, cars: lot.car && pr.cars });
  }
  const i = S.lots.findIndex((l) => l.id === m.id), l = S.lots[i]; if (!l) return list(p, { err: 'Этого уже нет: купили или сняли с продажи' });
  if (m.a === 'back') { if (!mine(p, l)) return fail(p, 'Это не ваше объявление'); S.lots.splice(i, 1); const inv = l.k === 'item' ? addInv(p, l.it, l.n) : undefined; if (l.car) putCar(acc, l.car); commit(); save(acc); return list(p, { ok: 'Снято с продажи', inv, cars: l.car && pr.cars }); }
  if (m.a === 'buy') {
    if (mine(p, l)) return fail(p, 'Это ваше объявление'); if (Date.now() > l.at + LIFE) return list(p, { err: 'Срок объявления вышел' }); if (m.price !== l.price) return list(p, { err: 'Цена изменилась' }); if (money(acc) < l.price) return fail(p, `Недостаточно денег. Нужно ${rub(l.price)}`); if (l.car && pr.cars.length >= slotsOf(acc)) return fail(p, 'Гараж заполнен: продайте машину или купите места');
    S.lots.splice(i, 1); const cash = Math.min(Number(pr.cash) || 0, l.price), bank = l.price - cash; pr.cash -= cash; pr.bank -= bank; const inv = l.k === 'item' ? addInv(p, l.it, l.n) : undefined; if (l.car) putCar(acc, l.car);
    const got = l.price - Math.ceil(l.price * FEE); payTo(l.seller, got, `${acc.name} купил ${l.car ? 'вашу машину' : 'ваши вещи'} на рынке: ${rub(got)} на счёт`); commit(); save(acc); console.log(`[рынок] ${acc.name} ← ${l.seller}: ${l.car?.model || l.it + '×' + l.n} за ${rub(l.price)}`);
    list(p, { ok: l.car ? 'Машина в вашем гараже' : 'Покупка в инвентаре', cash: -cash, bank: -bank, inv, cars: l.car && pr.cars, bought: l.car && 1 });
  }
}
