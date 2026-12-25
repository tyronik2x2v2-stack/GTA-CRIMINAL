// Семьи: состав с рангами, общий счёт, склад вещей и гараж. Всё хранит сервер; кто взял общую машину, тот её и водит.
import { putCar, takeCar, slotsOf } from './donate.js';
import { ITEM_PRICE } from './market.js';

export const PRICE = 300000, MAX = 30, CARS = 12, RANKS = ['', 'Новичок', 'Свой', 'Доверенный', 'Заместитель', 'Глава'], FAR = 1e6, STACK = 500;
const COLORS = ['#ff3045', '#ff922b', '#ffd43b', '#51cf66', '#22b8cf', '#4c8dff', '#9775fa', '#f06595', '#ced4da'];
let ctx = null;
import { stProxy } from './db.js';
const _fb = {}, _fbBy = new Map();
const S = stProxy(() => ctx?.st?.('fam') || _fb); // семьи текущего мира
const BM = () => (ctx.st ? ctx.st('famBy') : _fbBy); // ник → семья (текущий мир)
const int = (v) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : 0), has = (o, k) => Object.hasOwn(o, k), key = (n) => ctx.key(n), clean = (t, n) => String(t ?? '').replace(/[^\p{L}\p{N} .'-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n);
const save = (acc) => ctx.db.putAccount(key(acc.name), acc), commit = () => ctx.db.putKV('families', S), send = (p, m) => ctx.send(p, { t: 'fam', ...m }), fail = (p, err) => send(p, { err }), rub = (n) => '$' + Number(n).toLocaleString('ru-RU');
export const famOf = (name) => BM().get(key(name)) || null, tagOf = (acc) => { const f = famOf(acc.name); return f ? [f.tag, f.color] : undefined; };
const rank = (f, name) => f.members[key(name)]?.r || 0, online = (f) => [...ctx.players.values()].filter((q) => has(f.members, key(q.name)));
const note = (f, text) => { f.log.unshift({ at: Date.now(), text }); f.log.length = Math.min(f.log.length, 25); };
const view = (f, p) => ({ id: f.id, name: f.name, tag: f.tag, color: f.color, bank: f.bank, inv: f.inv, log: f.log, r: rank(f, p.name), max: MAX, cars: f.cars.map((c) => ({ ...c })), slots: CARS, members: Object.values(f.members).map((x) => ({ ...x, on: [...ctx.players.values()].some((q) => key(q.name) === key(x.n)) ? 1 : 0 })).sort((a, b) => b.r - a.r || b.on - a.on) });
const info = (p, more = {}) => { const f = famOf(p.name); send(p, { a: 'info', fam: f ? view(f, p) : null, price: PRICE, ranks: RANKS, colors: COLORS, ...more }); };
const tell = (f, but) => { for (const q of online(f)) if (q !== but) info(q); };
const say = (f, text) => { for (const q of online(f)) send(q, { a: 'say', sys: 1, tag: f.tag, color: f.color, text }); };
const look = (name) => { const q = [...ctx.players.values()].find((x) => key(x.name) === key(name)); if (q) ctx.look(q); };

export async function initFamily(c) { ctx = c; Object.assign(S, (await c.db.getKV('families')) || {}); S.list ||= []; S.seq ||= 0; BM().clear(); for (const f of S.list) { for (const n of Object.keys(f.members)) BM().set(n, f); for (const x of f.cars) delete x.out; } } // { db, players, send, key, look }
export function famRenamed(old, name) { const f = BM().get(key(old)); if (!f) return; const m = f.members[key(old)]; delete f.members[key(old)]; m.n = name; f.members[key(name)] = m; BM().delete(key(old)); BM().set(key(name), f); for (const c of f.cars) if (c.out && key(c.out) === key(old)) c.out = name; commit(); }
// вышел из игры — машина возвращается в общий гараж
export function famLeave(p) { const f = famOf(p.name); if (!f) return; let n = 0; for (const c of f.cars) if (c.out && key(c.out) === key(p.name)) { delete c.out; n++; } setImmediate(() => tell(f)); return n; }
export function famCar(p, id, model) { const f = famOf(p.name); return f?.cars.find((c) => c.id === id && c.model === model && c.out && key(c.out) === key(p.name)) || null; }
export function famSay(p, text) { const f = famOf(p.name); if (!f) return false; for (const q of online(f)) send(q, { a: 'say', name: p.name, id: p.id, tag: f.tag, color: f.color, rank: RANKS[rank(f, p.name)], text }); return true; }
function out(f, name) { const k = key(name); delete f.members[k]; BM().delete(k); for (const c of f.cars) if (c.out && key(c.out) === k) delete c.out; look(name); }

export function famMsg(p, m) {
  const acc = p.acc, pr = acc.profile, f = famOf(p.name), r = f ? rank(f, p.name) : 0, have = (Number(pr.cash) || 0) + (Number(pr.bank) || 0); if (m.a === 'info') return info(p);
  const done = (ok, more = {}) => { commit(); save(acc); info(p, { ok, ...more }); const g = famOf(p.name) || f; if (g) tell(g, p); };
  if (m.a === 'new') {
    if (f) return fail(p, 'Вы уже в семье'); const name = clean(m.name, 24), tag = clean(m.tag, 5).replace(/ /g, '').toUpperCase(); if (name.length < 3) return fail(p, 'Название: от 3 до 24 букв'); if (tag.length < 2) return fail(p, 'Тег: от 2 до 5 букв'); if (S.list.some((x) => key(x.name) === key(name) || x.tag === tag)) return fail(p, 'Такое название или тег уже есть'); if (have < PRICE) return fail(p, `Недостаточно денег. Нужно ${rub(PRICE)}`);
    const cash = Math.min(Number(pr.cash) || 0, PRICE), bank = PRICE - cash; pr.cash -= cash; pr.bank -= bank; const g = { id: ++S.seq, name, tag, color: COLORS.includes(m.color) ? m.color : COLORS[0], members: { [key(p.name)]: { n: p.name, r: 5, at: Date.now() } }, bank: 0, inv: {}, cars: [], log: [], seq: 0, at: Date.now() }; note(g, `${p.name} создал семью`); S.list.push(g); BM().set(key(p.name), g); ctx.look(p); return done(`Семья «${name}» создана`, { cash: -cash, bank: -bank });
  }
  if (m.a === 'join') {
    const g = p.famAsk && p.famAsk.until > Date.now() && S.list.find((x) => x.id === p.famAsk.id); p.famAsk = null; if (f) return fail(p, 'Вы уже в семье'); if (!g) return fail(p, 'Приглашение уже не действует'); if (Object.keys(g.members).length >= MAX) return fail(p, 'В семье нет мест');
    g.members[key(p.name)] = { n: p.name, r: 1, at: Date.now() }; BM().set(key(p.name), g); note(g, `${p.name} вступил в семью`); say(g, `${p.name} теперь в семье`); ctx.look(p); return done(`Вы в семье «${g.name}»`);
  }
  if (!f) return info(p, { err: 'Вы не состоите в семье' });
  const who = has(f.members, key(m.n || '')) ? f.members[key(m.n)] : null, need = (n) => { if (r >= n) return true; fail(p, `Нужен ранг «${RANKS[n]}»`); return false; };
  if (m.a === 'invite') {
    if (!need(4)) return; const q = ctx.players.get(int(m.id)); if (!q || q === p) return fail(p, 'Игрок не найден'); if (famOf(q.name)) return fail(p, 'Он уже в семье'); if (Object.keys(f.members).length >= MAX) return fail(p, 'В семье нет мест'); if ((q.famAsk?.until || 0) > Date.now()) return fail(p, 'Он ещё думает над прошлым приглашением'); q.famAsk = { id: f.id, until: Date.now() + 60000 }; send(q, { a: 'ask', name: f.name, by: p.name }); return send(p, { ok: `Приглашение отправлено: ${q.name}` });
  }
  if (m.a === 'kick') { if (!need(4)) return; if (!who || who.r >= r) return fail(p, 'Его выгнать нельзя'); out(f, who.n); note(f, `${p.name} выгнал ${who.n}`); const q = [...ctx.players.values()].find((x) => key(x.name) === key(who.n)); if (q) info(q, { err: `Вас выгнали из семьи «${f.name}»` }); return done(`${who.n} больше не в семье`); }
  if (m.a === 'rank') { const n = int(m.r); if (!need(4)) return; if (!who || who.r >= r || n < 1 || n >= r) return fail(p, 'Такой ранг выдать нельзя'); who.r = n; note(f, `${p.name}: ${who.n} теперь «${RANKS[n]}»`); return done(`${who.n}: ${RANKS[n]}`); }
  if (m.a === 'leave') { if (r === 5) return fail(p, 'Глава может только передать или распустить семью'); out(f, p.name); note(f, `${p.name} ушёл из семьи`); return done('Вы вышли из семьи'); }
  if (m.a === 'give') { if (!need(5)) return; if (!who || who.r === 5) return fail(p, 'Выберите участника'); who.r = 5; f.members[key(p.name)].r = 4; note(f, `Новый глава: ${who.n}`); return done(`Новый глава семьи: ${who.n}`); }
  if (m.a === 'end') { // распустить: деньги и машины — главе
    if (!need(5)) return; if (f.cars.length + pr.cars.length > slotsOf(acc)) return fail(p, 'Машины семьи не поместятся в ваш гараж: сначала разберите их'); const inv = {}; for (const c of f.cars) { const { out: o, by: b, ...x } = c; putCar(acc, x); } for (const [i, n] of Object.entries(f.inv)) if (n > 0) inv[i] = n; pr.inv = { ...pr.inv }; for (const [i, n] of Object.entries(inv)) pr.inv[i] = int(pr.inv[i]) + n; p.invAt = Date.now(); const sum = f.bank; pr.bank = (Number(pr.bank) || 0) + sum; const all = Object.values(f.members).map((x) => x.n); S.list.splice(S.list.indexOf(f), 1); const on = online(f); for (const n of all) { BM().delete(key(n)); look(n); } for (const q of on) if (q !== p) info(q, { err: `Семья «${f.name}» распущена` }); commit(); save(acc); return info(p, { ok: 'Семья распущена', bank: sum, inv, mycars: pr.cars });
  }
  if (m.a === 'put') { const n = int(m.sum); if (n < 1 || n > 1e9) return; if (have < n) return fail(p, 'У вас столько нет'); const cash = Math.min(Number(pr.cash) || 0, n), bank = n - cash; pr.cash -= cash; pr.bank -= bank; f.bank += n; note(f, `${p.name} положил ${rub(n)}`); return done(`На счёте семьи ${rub(f.bank)}`, { cash: -cash, bank: -bank }); }
  if (m.a === 'get') { const n = int(m.sum); if (!need(4) || n < 1) return; if (f.bank < n) return fail(p, 'На счёте семьи столько нет'); f.bank -= n; pr.bank = (Number(pr.bank) || 0) + n; note(f, `${p.name} снял ${rub(n)}`); return done(`Снято ${rub(n)} на ваш счёт`, { bank: n }); }
  if (m.a === 'inp' || m.a === 'ing') { const i = String(m.it || ''), n = int(m.n); if (!has(ITEM_PRICE, i) || n < 1 || n > STACK) return; const put = m.a === 'inp', my = int(pr.inv?.[i]), st = int(f.inv[i]); if (!put && !need(2)) return; if (put ? my < n : st < n) return fail(p, put ? 'Столько у вас нет' : 'На складе столько нет'); if (put && st + n > STACK) return fail(p, `На складе помещается ${STACK} штук`); f.inv[i] = st + (put ? n : -n); pr.inv = { ...pr.inv, [i]: my + (put ? -n : n) }; p.invAt = Date.now(); return done(put ? 'Положено на склад' : 'Взято со склада', { inv: { [i]: put ? -n : n } }); }
  if (m.a === 'carin') { const c = pr.cars?.find((x) => x.id === m.id); if (!c) return fail(p, 'Машина не найдена'); if (c.vc) return fail(p, 'Эксклюзивная машина остаётся у владельца'); if (f.cars.length >= CARS) return fail(p, `В общем гараже ${CARS} мест`); const x = takeCar(acc, c.id); x.id = ++f.seq; x.by = p.name; f.cars.push(x); note(f, `${p.name} поставил машину в гараж: ${x.pl}`); return done('Машина в общем гараже', { mycars: pr.cars }); }
  const c = f.cars.find((x) => x.id === m.id); if (!c) return info(p, { err: 'Этой машины в гараже нет' }); const busy = c.out && key(c.out) !== key(p.name);
  if (m.a === 'carout') { if (r < 4 && key(c.by || '') !== key(p.name)) return fail(p, 'Забрать может тот, кто поставил, глава или заместитель'); if (busy) return fail(p, `На ней ездит ${c.out}`); if (pr.cars.length >= slotsOf(acc)) return fail(p, 'Ваш гараж заполнен'); f.cars.splice(f.cars.indexOf(c), 1); const { out: o, by: b, ...x } = c; putCar(acc, x); note(f, `${p.name} забрал машину: ${x.pl}`); return done('Машина в вашем гараже', { mycars: pr.cars }); }
  if (m.a === 'drive') { if (busy) return fail(p, `На ней ездит ${c.out}`); for (const x of f.cars) if (x.out && key(x.out) === key(p.name)) delete x.out; c.out = p.name; if (m.keep) { info(p); return; } info(p, { drive: { ...c, id: FAR + c.id, fam: 1 } }); tell(f, p); return; }
  if (m.a === 'park') { if (busy) return; const fuel = Number(m.fuel); if (m.fuel != null && Number.isFinite(fuel)) c.fuel = Math.max(0, Math.min(400, Math.round(fuel * 10) / 10)); delete c.out; commit(); info(p); tell(f, p); }
}
