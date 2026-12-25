// Чем заняться одному: гонки на время, трюки и машины на заказ.
// Время гонки, награды и рекорды считает сервер: игра присылает только «проехал ворота» и «прыгнул».
import { give, push } from './donate.js';
import { RACES, SPOTS, DROPS } from './races.js';

const MSK = 3 * 36e5, day = (now) => Math.floor((now + MSK) / 864e5), T = new Map(RACES.map((r) => [r.id, r]));
export const MEDALS = [null, ['бронза', 400, 150], ['серебро', 800, 250], ['золото', 1500, 400]]; // [название, первая награда, за повтор]
export const LIMIT = { race: 12, stunt: 20, order: 8 }; // оплаченных за сутки
export const SPOT_PAY = 600, SPOTS_VC = 100, FIND_MS = 15 * 60000, WAIT_MS = 120000;
// модель → сколько платит покупатель за целую машину
export const WANTED = { sedan: 700, hatch: 600, suv: 1000, muscle: 1300, van: 650, sport: 2000, sultan: 1700, elegy: 1500, buffalo: 1400, sabre: 1100, admiral: 900, banshee: 2100, landstal: 1000, premier: 800, comet: 1900, washing: 1000 };

let ctx = null, dirty = false;
import { stProxy } from './db.js';
const _fb = {};
const top = stProxy(() => ctx?.st?.('races') || _fb); // рекорды текущего мира
export async function initFun(c) { ctx = c; Object.assign(top, (await c.db.getKV('races')) || {}); setInterval(flushFun, 5000).unref(); } // { db, send, broadcast, key }
export const flushFun = () => { if (dirty) { dirty = false; ctx.db.putKV('races', top); } };
const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc), send = (p, m) => ctx.send(p, { t: 'fun', ...m }), fail = (p, err, more) => send(p, { err, ...more });

export function mine(acc, now = Date.now()) { const s = (acc.fun ||= { best: {}, md: {}, sp: [], day: 0, n: {} }); if (s.day !== day(now)) { s.day = day(now); s.n = {}; } return s; }
export const funState = (acc, now) => { const s = mine(acc, now); return { best: s.best, md: s.md, sp: s.sp, n: s.n, top: Object.fromEntries(RACES.map((r) => [r.id, (top[r.id] || []).slice(0, 5)])) }; };
const count = (s, k) => (s.n[k] || 0) < LIMIT[k] && ((s.n[k] = (s.n[k] || 0) + 1), true);
function pay(p, g) { const o = give(p, g); if (g.inv) p.invAt = Date.now(); save(p.acc); if (g.vc) push(p); return { money: o.money, inv: o.inv, exp: g.exp }; }
const wheel = (p) => p.v && p.v.seat === 0 && p.v.d === p.id, near = (p, x, z, R) => Math.hypot(p.x - x, p.z - z) < R;
export const medalOf = (r, sec) => (sec <= r.gold ? 3 : sec <= r.silver ? 2 : sec <= r.bronze ? 1 : 0);

function finish(p, now, said) {
  const R = p.race, r = R.r, s = mine(p.acc, now); p.race = null; let ms = now - R.at;
  if (Number.isFinite(said) && Math.abs(said - ms) < 1500) ms = Math.round(said); // своё время игры точнее: без задержки сети
  if (r.len / (ms / 1000) > 85) return fail(p, 'Время гонки не засчитано');
  const md = medalOf(r, ms / 1000), was = s.md[r.id] || 0, first = !s.best[r.id], old = s.best[r.id] || Infinity, k = r.id === 'road' ? 1.5 : 1; let money = 0;
  if (md > was) { money = MEDALS[md][1] - (was ? MEDALS[was][1] : 0); s.md[r.id] = md; } else if (md && count(s, 'race')) money = MEDALS[md][2]; money = Math.round(money * k);
  if (ms < old) s.best[r.id] = ms;
  const l = (top[r.id] ||= []), i = l.findIndex((x) => x[0] === p.acc.name), lead = l[0]?.[1] ?? Infinity; let place = 0;
  if (i < 0 || ms < l[i][1]) { if (i >= 0) l.splice(i, 1); l.push([p.acc.name, ms, p.v?.m || '']); l.sort((a, b) => a[1] - b[1]); l.length = Math.min(l.length, 10); place = l.findIndex((x) => x[0] === p.acc.name) + 1; dirty = true; }
  send(p, { a: 'finish', id: r.id, ms, md, best: s.best[r.id], record: ms < old && !first, place, ...pay(p, { money, exp: md > was ? 1 : 0 }), st: funState(p.acc, now) });
  if (ms < lead && l.length > 1) ctx.broadcast({ t: 'fun', a: 'record', id: r.id, name: p.acc.name, ms });
}

const raceMsg = {
  race(p, m, now) {
    const r = T.get(m.id); if (!r) return; const [x, , z] = r.cp[0]; if (!wheel(p)) return fail(p, 'Нужно быть за рулём'); if (!near(p, x, z, 60)) return fail(p, 'Подъезжайте к старту');
    p.race = { r, i: 1, at: now + 3000 }; send(p, { a: 'race', id: r.id });
  },
  cp(p, m, now) {
    const R = p.race; if (!R || m.i < R.i) return; if (m.i !== R.i || now < R.at - 500) { p.race = null; return fail(p, 'Гонка не засчитана: пропущены ворота', { over: 1 }); } const [x, , z] = R.r.cp[R.i], [ax, , az] = R.r.cp[R.i - 1];
    if (!wheel(p) || !near(p, x, z, 70)) return send(p, { a: 'again', i: m.i, ms: m.ms }); const d = Math.hypot(x - ax, z - az), t = now - (R.last || R.at); if (d / (Math.max(t, 1) / 1000) > 110) { p.race = null; return fail(p, 'Гонка не засчитана', { over: 1 }); }
    R.last = now; R.i++; if (R.i >= R.r.cp.length) finish(p, now, Number(m.ms));
  },
  quit(p) { p.race = null; },
  // прыжок на машине: игра меряет полёт, сервер проверяет пределы и платит
  stunt(p, m, now) {
    if (!wheel(p) || now - (p.stAt || 0) < 2500) return; p.stAt = now; const s = mine(p.acc, now), d = Math.min(200, Number(m.d) || 0), h = Math.min(60, Math.max(0, Number(m.h) || 0)), f = Math.min(4, Math.max(0, Math.floor(Number(m.f) || 0))); if (d < 15) return;
    let money = 0, vc = 0, spot = null; const i = SPOTS.findIndex((q, k) => !s.sp.includes(k) && near(p, q[0], q[2], 130));
    if (i >= 0) { s.sp.push(i); spot = s.sp.length; money += SPOT_PAY; if (spot === SPOTS.length) vc = SPOTS_VC; }
    if (count(s, 'stunt')) money += Math.min(500, Math.round(d * 3 + h * 12 + f * 150)); if (d > (s.far || 0)) s.far = Math.round(d * 10) / 10;
    send(p, { a: 'stunt', d, h, f, spot, vc, far: s.far, ...pay(p, { money, vc }), st: funState(p.acc, now) });
  },
  // машина на заказ: какую и куда — решает сервер
  order(p, m, now) {
    const s = mine(p.acc, now); if (['police', 'fbi', 'army', 'gov'].includes(p.acc.profile.faction)) return fail(p, 'Сотрудникам государства такие заказы не дают');
    if (p.order) return send(p, { a: 'order', ...view(p.order, now) }); if ((s.n.order || 0) >= LIMIT.order) return fail(p, 'На сегодня заказов больше нет. Приходите завтра'); const left = (p.orderAt || 0) - now; if (left > 0) return fail(p, `Новый заказ будет через ${Math.ceil(left / 1000)} с`);
    const L = Object.keys(WANTED), model = L[Math.floor(Math.random() * L.length)], far = DROPS.map((d) => [Math.hypot(d[1] - p.x, d[3] - p.z), d]).filter((d) => d[0] > 500).sort((a, b) => a[0] - b[0]).slice(0, 3), [d, to] = far[Math.floor(Math.random() * far.length)];
    p.order = { model, pay: Math.round((WANTED[model] + Math.min(900, d * 0.25)) / 10) * 10, to, at: now, until: now + FIND_MS }; const pick = !(p.acc.profile.inv?.lockpick > 0) ? pay(p, { inv: { lockpick: 1 } }) : {};
    send(p, { a: 'order', ...pick, ...view(p.order, now), fresh: 1 });
  },
  drop(p, m, now) {
    const o = p.order; if (!o) return; if (now > o.until) { p.order = null; return fail(p, 'Покупатель не дождался', { over: 1 }); } if (!wheel(p) || p.v.m !== o.model || !near(p, o.to[1], o.to[3], 30) || now - o.at < 25000) return;
    const s = mine(p.acc, now), hp = Math.max(0, Math.min(1, Number(m.hp) || 0)); p.order = null; p.orderAt = now + WAIT_MS; if (!count(s, 'order')) return; s.cars = (s.cars || 0) + 1;
    const money = Math.round(o.pay * (0.4 + 0.6 * hp) / 10) * 10; send(p, { a: 'sold', model: o.model, hp, ...pay(p, { money, exp: 1 }), st: funState(p.acc, now) });
  },
  cancel(p, m, now) { if (p.order) { p.order = null; p.orderAt = now + WAIT_MS; } },
  state(p, m, now) { send(p, { a: 'state', st: funState(p.acc, now) }); },
};
const view = (o, now) => ({ model: o.model, pay: o.pay, to: o.to, left: o.until - now });
export function funMsg(p, m, now = Date.now()) { if (Object.hasOwn(raceMsg, m.a)) raceMsg[m.a](p, m, now); }
