// Вещи: передать, выбросить, подобрать, убрать в багажник своей машины или в дом.
// Каждая вещь всегда лежит ровно в одном месте: сервер снимает её здесь и сразу кладёт туда.
import { don } from './donate.js';
import { LIMIT, LAW_GUN, MELEE, isThing, gunOf, whole, kgOf, weigh, carried, maxKg } from './kg.js';

export const LIFE = 10 * 60e3, NEAR = 5, STACK = 999, MY_DROPS = 20, ALL_DROPS = 400;
let ctx = null, seq = 0; const _fbG = new Map();
const GM = () => (ctx.st ? ctx.st('ground') : _fbG); // выброшенные вещи текущего мира
const int = (v) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : 0), r2 = (v) => Math.round(v * 100) / 100;
const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc), send = (p, m) => ctx.send(p, { t: 'inv', ...m }), fail = (p, err) => send(p, { err });
const pub = (d) => ({ i: d.i, k: d.k, n: d.n, x: d.x, y: d.y, z: d.z, mp: d.mp });
export function initThings(c) { ctx = c; setInterval(sweep, 5000).unref(); } // { db, players, send, key, broadcast }
export const dropsNow = () => [...GM().values()].map(pub);
export function sweep(now = Date.now()) { for (const d of GM().values()) if (now > d.till) gone(d); }
const gone = (d) => { GM().delete(d.i); ctx.broadcast({ t: 'inv', a: 'gone', i: d.i }); };

// ---------- что где лежит ----------
const have = (acc, k) => { const g = gunOf(k), pr = acc.profile; return int(g ? pr.weapons?.[g] : pr.inv?.[k]); };
// положить игроку или забрать у него (n < 0); то, что вернулось, игра прибавляет у себя
function change(p, k, n, out) {
  const g = gunOf(k), pr = p.acc.profile; if (g) { const w = { ...pr.weapons }, v = Math.min(STACK, int(w[g]) + n); if (v > 0) w[g] = v; else { delete w[g]; if (pr.wsel === g) pr.wsel = ''; } pr.weapons = w; p.gunAt = Date.now(); (out.guns ||= {})[g] = (out.guns[g] || 0) + n; }
  else { pr.inv = { ...pr.inv, [k]: Math.max(0, int(pr.inv?.[k]) + n) }; p.invAt = Date.now(); (out.inv ||= {})[k] = (out.inv[k] || 0) + n; }
}
const free = (acc) => maxKg(don(acc).on) - weigh(carried(acc.profile));
// сколько штук помещается по весу и по размеру стопки
const fits = (k, n, kg, was) => { was = int(was); n = Math.min(n, (MELEE.includes(gunOf(k)) ? 1 : STACK) - was); return whole(k) ? (was || kgOf(k) <= kg + 1e-6 ? n : 0) : Math.min(n, Math.floor((kg + 1e-6) / kgOf(k))); }; // второй такой же ствол — это только патроны
const heavy = (k, was) => (whole(k) && was ? 'Такое у вас уже есть' : 'Не помещается: слишком тяжело');
const box = (acc, where, make) => { if (where === 'home') return acc.profile.house == null ? null : acc.home || (make ? (acc.home = {}) : {}); const id = int(where); if (!acc.profile.cars?.some((c) => c.id === id)) return null; const t = (make ? (acc.trunk ||= {}) : acc.trunk || {}); return t[id] || (make ? (t[id] = {}) : {}); };
const roomOf = (where) => (where === 'home' ? LIMIT.home : LIMIT.car);
// машину или дом продали, а вещи остались: они возвращаются к хозяину
function settle(p, out) {
  const acc = p.acc; let n = 0; const back = (o) => { for (const [k, v] of Object.entries(o)) if (isThing(k) && v > 0) { change(p, k, int(v), out); n++; } };
  for (const id of Object.keys(acc.trunk || {})) if (!acc.profile.cars?.some((c) => c.id === Number(id))) { back(acc.trunk[id]); delete acc.trunk[id]; }
  if (acc.home && acc.profile.house == null) { back(acc.home); delete acc.home; } if (n) save(acc); return n;
}
export function thingsJoin(acc) { return settle({ acc }, {}) ? ['Вещи из проданной машины или дома вернулись в инвентарь'] : []; }
const state = (acc) => ({ home: acc.profile.house == null ? null : acc.home || {}, cars: acc.trunk || {} });

export function thingsMsg(p, m, now = Date.now()) {
  const acc = p.acc, out = {}; if (m.a === 'open') { const back = settle(p, out); return send(p, { a: 'state', ...state(acc), ...out, ok: back ? 'Вещи из проданной машины или дома вернулись в инвентарь' : undefined }); }
  if (now - (p.thAt || 0) < 120) return fail(p, 'Подождите немного'); p.thAt = now; if (p.frozen || p.duel) return;
  if (m.a === 'take') {
    const d = GM().get(int(m.i)); if (!d || now > d.till) return send(p, { a: 'gone', i: int(m.i), err: 'Этого здесь уже нет' }); if (p.v || p.i || p.mp !== d.mp || Math.hypot(p.x - d.x, p.z - d.z) > NEAR || (d.mp && Math.abs(p.y - d.y) > 4)) return fail(p, 'Подойдите ближе');
    const n = fits(d.k, d.n, free(acc), have(acc, d.k)); if (n < 1) return fail(p, heavy(d.k, have(acc, d.k))); change(p, d.k, n, out); d.n -= n; if (d.n < 1) gone(d); else ctx.broadcast({ t: 'inv', a: 'put', d: pub(d) }); save(acc); return send(p, { a: 'took', k: d.k, n, ...out });
  }
  const k = m.k; if (!isThing(k)) return;
  if (m.a === 'get') {
    const b = box(acc, m.from); if (!b) return fail(p, 'Отсюда не взять'); const was = int(b[k]); let n = whole(k) ? was : Math.min(int(m.n), was); if (n < 1) return fail(p, 'Этого здесь нет'); n = fits(k, n, free(acc), have(acc, k)); if (n < 1) return fail(p, heavy(k, have(acc, k)));
    b[k] = was - n; if (!b[k]) delete b[k]; change(p, k, n, out); save(acc); return send(p, { a: 'state', ...state(acc), ...out, moved: [k, n] });
  }
  const mine = have(acc, k); let n = whole(k) ? mine : Math.min(int(m.n), mine); if (n < 1) return fail(p, 'Этого у вас нет'); if (LAW_GUN.includes(gunOf(k))) return fail(p, 'Служебное оружие передавать и оставлять нельзя');
  if (m.a === 'put') {
    const b = box(acc, m.to, true); if (!b) return fail(p, 'Сюда не положить'); n = fits(k, n, roomOf(m.to) - weigh(b), b[k]); if (n < 1) return fail(p, m.to === 'home' ? 'Дома больше нет места' : 'Багажник полон'); change(p, k, -n, out); b[k] = int(b[k]) + n; save(acc); return send(p, { a: 'state', ...state(acc), ...out, moved: [k, n] });
  }
  if (m.a === 'give') {
    const q = ctx.players.get(int(m.to)); if (!q || q === p || q.mp !== p.mp || (q.i || '') !== (p.i || '') || Math.hypot(q.x - p.x, q.z - p.z) > NEAR) return fail(p, 'Игрок слишком далеко'); if (q.duel || q.frozen) return fail(p, 'Сейчас передать нельзя');
    n = fits(k, n, free(q.acc), have(q.acc, k)); if (n < 1) return fail(p, `${q.name} больше не унесёт`); const got = {}; change(p, k, -n, out); change(q, k, n, got); save(acc); save(q.acc); console.log(`[вещи] ${p.name} → ${q.name}: ${k} ×${n}`); send(q, { a: 'got', from: p.id, name: p.name, k, n, ...got }); return send(p, { a: 'gave', to: q.id, name: q.name, k, n, ...out });
  }
  if (m.a === 'drop') {
    if (p.v || p.i || p.y > 850) return fail(p, 'Выбросить вещь можно на улице, не в машине'); const my = [...GM().values()].filter((d) => d.by === acc.name).length; if (my >= MY_DROPS || GM().size >= ALL_DROPS) return fail(p, 'Вокруг уже слишком много брошенных вещей');
    change(p, k, -n, out); const a = Math.random() * 6.28, d = { i: ++seq, k, n, x: r2(p.x + Math.sin(a) * 0.5), y: r2(p.y || 0), z: r2(p.z + Math.cos(a) * 0.5), mp: p.mp, by: acc.name, till: now + LIFE }; GM().set(d.i, d); save(acc); send(p, { a: 'dropped', k, n, ...out }); ctx.broadcast({ t: 'inv', a: 'put', d: pub(d) });
  }
}
