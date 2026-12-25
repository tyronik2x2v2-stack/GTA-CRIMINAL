// Новый год: подарки на улицах и под ёлкой, салюты, бенгальские огни и снежки.
// Кто что нашёл и что внутри, решает сервер: игра присылает только номер подарка, рядом с которым стоит игрок.
import { readFile } from 'node:fs/promises';
import { don, give, push } from './donate.js';

const DAY = 864e5, MSK = 3 * 36e5; // сутки праздника — по московскому времени
export const PER_DAY = 60, NEAR = 9, TREE_NEAR = 16;
let ctx = null, P = [], T = [], today = '';
const day = (now) => Math.floor((now + MSK) / DAY), date = (now) => new Date(now + MSK);
// праздник: с 15 декабря по 14 января. HOLIDAY=1 или 0 включает и выключает его на сервере вручную
export const holiday = (now = Date.now()) => { if (process.env.HOLIDAY) return process.env.HOLIDAY !== '0'; const d = date(now), m = d.getUTCMonth(), n = d.getUTCDate(); return (m === 11 && n >= 15) || (m === 0 && n < 15); };
export const yearOf = (now = Date.now()) => { const d = date(now); return d.getUTCFullYear() + (d.getUTCMonth() > 5 ? 1 : 0); };
const eve = (now) => { const d = date(now); return (d.getUTCMonth() === 11 && d.getUTCDate() === 31) || (d.getUTCMonth() === 0 && d.getUTCDate() === 1); };
export async function initHoliday(c) { ctx = c; const g = JSON.parse(await readFile(new URL('./gifts.json', import.meta.url), 'utf8')); P = g.gifts; T = g.trees; today = holiday() ? day(Date.now()) : ''; setInterval(tick, 1000).unref(); } // { db, players, send, key, broadcast }

// каждый день подарки лежат в новых местах, у всех игроков одинаково
export function spots(now = Date.now()) {
  let h = Math.imul(day(now) + 7, 2654435761) >>> 0; const l = P.map((_, i) => i), out = [];
  while (out.length < PER_DAY && l.length) { h = (Math.imul(h ^ (h >>> 15), 2246822519) + 1013904223) >>> 0; out.push(l.splice(h % l.length, 1)[0]); }
  return out;
}
// за сколько найденных подарков дают большую награду
export const GOALS = [
  [5, { inv: { salut: 3, mandarin: 5 } }, '3 салюта и 5 мандаринов'], [15, { acc: 'santa' }, 'Шапка Деда Мороза'], [30, { vc: 40 }, '40 VC'], [50, { acc: 'deer' }, 'Оленьи рога'],
  [80, { vc: 80, inv: { salut: 5 } }, '80 VC и 5 салютов'], [120, { acc: 'sack' }, 'Мешок с подарками'], [180, { vc: 200, money: 25000 }, '200 VC и $25 000'],
];
const NAMES = { salut: 'салют', sparkler: 'бенгальские огни', mandarin: 'мандарины', medkit: 'аптечка', repair: 'ремкомплект', burger: 'бургер', canister: 'канистра' };
const r = (a, b) => a + Math.floor(Math.random() * (b - a + 1)), pick = (l) => l[r(0, l.length - 1)], money = (n) => '$' + n.toLocaleString('ru-RU').replace(/\s/g, ' ');
const text = (g) => [g.money && money(g.money), g.vc && `${g.vc} VC`, ...Object.entries(g.inv || {}).map(([k, n]) => NAMES[k] + (n > 1 ? ` ×${n}` : ''))].filter(Boolean).join(', ');
function prize() { const x = Math.random(); return x < 0.5 ? { money: r(6, 22) * 50 } : x < 0.72 ? { inv: { mandarin: r(2, 4) } } : x < 0.84 ? { inv: { [pick(['salut', 'sparkler'])]: r(1, 2) } } : x < 0.92 ? { inv: { [pick(['medkit', 'repair', 'burger', 'canister'])]: 1 } } : x < 0.985 ? { vc: r(1, 3) } : { money: 5000 }; }

const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc);
export function mine(acc, now = Date.now()) { let s = acc.ny; if (s?.y !== yearOf(now)) s = acc.ny = { y: yearOf(now), day: 0, got: [], n: 0, tree: 0, days: 0, ms: 0 }; if (s.day !== day(now)) { s.day = day(now); s.got = []; } return s; }
// что видит игра: места на сегодня, что уже найдено, ёлки и награды
export function holidayState(acc, now = Date.now()) {
  if (!holiday(now)) return null; const s = mine(acc, now);
  return { spots: spots(now).map((i) => [i, ...P[i]]), got: s.got, n: s.n, tree: s.tree === day(now), trees: T, goals: GOALS.map(([n, , t]) => [n, t]), ms: s.ms, year: yearOf(now) };
}
// выдать и сразу записать, чтобы сохранение, которое уже летит, вещи не стёрло
function reward(p, g) { const acc = p.acc; if (g.acc && don(acc).acc.includes(g.acc)) g = { ...g, acc: undefined, vc: (g.vc || 0) + 30 }; const o = give(p, g); if (g.inv) p.invAt = Date.now(); save(acc); if (g.vc || g.acc) push(p); return { money: o.money, inv: o.inv }; }
const send = (p, m) => ctx.send(p, { t: 'ny', ...m }), fail = (p, err, more) => send(p, { err, ...more });
const near = (m, R) => { for (const q of ctx.players.values()) if (Math.hypot(q.x - m.x, q.z - m.z) < R) ctx.send(q, m); };
const num = (v, lim) => (Number.isFinite(Number(v)) ? Math.max(-lim, Math.min(lim, Math.round(Number(v) * 100) / 100)) : 0);

export function holidayMsg(p, m, now = Date.now()) {
  const acc = p.acc;
  if (m.a === 'snow') { // снежок: сервер только показывает его соседям
    if (now - (p.snowAt || 0) < 350 || p.frozen || p.duel) return; p.snowAt = now; const v = (Array.isArray(m.v) ? m.v : []).slice(0, 3).map((x) => num(x, 26)); if (v.length < 3) return;
    near({ x: p.x, z: p.z, t: 'ny', a: 'snow', id: p.id, v, h: num(m.h, 3) }, 130); return;
  }
  if (m.a === 'use') { // салют и бенгальский огонь видят все рядом
    const k = m.k === 'salut' ? 'salut' : m.k === 'sparkler' ? 'sparkler' : ''; if (!k) return; if (now - (p.fireAt || 0) < (k === 'salut' ? 6000 : 1500)) return fail(p, 'Подождите немного'); const inv = acc.profile.inv || {};
    if (!((Number(inv[k]) || 0) > 0)) return fail(p, 'У вас этого нет'); p.fireAt = now; acc.profile.inv = { ...inv, [k]: inv[k] - 1 }; p.invAt = now; save(acc); send(p, { a: 'used', inv: { [k]: -1 } });
    near({ x: p.x, y: num(p.y, 2000), z: p.z, t: 'ny', a: k, id: p.id, s: r(1, 1e6), ry: num(p.ry, 7) }, k === 'salut' ? 450 : 130); return;
  }
  if (!holiday(now)) return fail(p, 'Праздник закончился'); const s = mine(acc, now);
  if (m.a === 'take') {
    const i = Number(m.i), q = P[i]; if (!Number.isInteger(i) || !q || !spots(now).includes(i)) return fail(p, 'Этого подарка уже нет', { fresh: holidayState(acc, now) }); if (s.got.includes(i)) return send(p, { a: 'got', i });
    if (p.v || Math.hypot(p.x - q[0], p.z - q[2]) > NEAR || (p.mp && Math.abs((p.y || 0) - q[1]) > 6)) return; if (now - (p.giftAt || 0) < 900) return; p.giftAt = now;
    const g = prize(); s.got.push(i); s.n++; const got = reward(p, g); send(p, { a: 'got', i, n: s.n, text: text(g), ...got });
    for (; s.ms < GOALS.length && s.n >= GOALS[s.ms][0]; ) { const [n, prizeOf, t] = GOALS[s.ms++], more = reward(p, prizeOf); send(p, { a: 'goal', ms: s.ms, n, text: t, ...more }); } save(acc); return;
  }
  if (m.a === 'tree') {
    if (s.tree === day(now)) return fail(p, 'Сегодня подарок под ёлкой вы уже взяли. Новый появится завтра'); if (p.v || !T.some(([x, z]) => Math.hypot(p.x - x, p.z - z) < TREE_NEAR)) return fail(p, 'Подойдите к большой ёлке'); s.tree = day(now); s.days++;
    const big = eve(now) ? 3 : 1, g = { money: (1000 + 250 * Math.min(10, s.days - 1)) * big, vc: 5 * big, inv: { salut: big, sparkler: 2 } }, got = reward(p, g); send(p, { a: 'tree', days: s.days, text: text(g), ...got });
  }
}
// раз в секунду: наступил новый день — новые подарки; полночь 31 декабря — поздравление всем, кто в игре
function tick(now = Date.now()) {
  const d = holiday(now) ? day(now) : ''; if (d === today) return; const was = today; today = d; for (const p of ctx.players.values()) send(p, { a: 'state', s: holidayState(p.acc, now) });
  const t = date(now); if (was !== '' && t.getUTCMonth() === 0 && t.getUTCDate() === 1) { ctx.broadcast({ t: 'ny', a: 'midnight', year: yearOf(now) }); for (const p of ctx.players.values()) { const g = { money: yearOf(now), vc: 20, inv: { salut: 3 } }; send(p, { a: 'gift', text: text(g), ...reward(p, g) }); } }
}
