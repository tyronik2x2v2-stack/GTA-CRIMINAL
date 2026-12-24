// Новичок: шаги первого дня и подарки за время в игре. Порядок и награды решает сервер, игра только сообщает, что шаг сделан.
import { give, push, lendCar, dropLent, ownCars } from './donate.js';
import { STEPS, prizeText } from './firststeps.js';
import { FIRST, DAILY } from './playgifts.js';

let ctx = null;
export function initStart(c) { ctx = c; setInterval(() => tick(), 5000).unref(); } // { db, players, send, key }
const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc);
const send = (p, m) => ctx.send(p, { t: 'nb', ...m });

// q — номер шага. Кто уже давно играет, первый день не проходит
export function mine(acc) { return (acc.nb ||= { q: (acc.profile?.level || 1) > 3 ? STEPS.length : 0 }); }
export const startState = (acc) => ({ q: mine(acc).q, g: giftState(acc) });

// ---------- подарки за время в игре ----------
const MSK = 3 * 36e5, day = (now) => Math.floor((now + MSK) / 864e5), IDLE = 150000;
// sec — сколько секунд засчитано, got — сколько подарков взято; первый набор со сменой дня не сгорает
export function giftsOf(acc, now = Date.now()) {
  const s = mine(acc), g = (s.g ||= { day: day(now), sec: 0, got: 0, first: 1 });
  if (g.day !== day(now)) { g.day = day(now); if (!g.first || g.got >= FIRST.length) { g.first = 0; g.sec = 0; g.got = 0; } }
  return g;
}
export const giftList = (g) => (g.first ? FIRST : DAILY);
export const giftState = (acc, now) => { const g = giftsOf(acc, now); return { sec: g.sec, got: g.got, first: g.first ? 1 : 0 }; };
// время идёт, только пока человек что-то делает: стоять часами ради подарка бесполезно
export function giftTime(p, sec, now = Date.now()) {
  const sig = Math.round(p.x * 2) + ':' + Math.round(p.z * 2) + ':' + Math.round((p.ry || 0) * 5); if (sig !== p.sig) { p.sig = sig; p.movedAt = now; }
  if (now - (p.movedAt || 0) > IDLE) return; const g = giftsOf(p.acc, now), l = giftList(g); if (g.got >= l.length) return;
  const need = l[g.got][0] * 60, was = g.sec; g.sec += sec; if (was < need && g.sec >= need) send(p, { a: 'ready', g: giftState(p.acc, now) });
}
function takeGift(p, now) {
  const g = giftsOf(p.acc, now), x = giftList(g)[g.got]; if (!x || g.sec < x[0] * 60) return send(p, { a: 'gifts', g: giftState(p.acc, now) });
  g.got++; const what = x[1], pr = p.acc.profile, more = {};
  if (what.wear) { const id = what.wear[pr.gender === 'f' ? 'f' : 'm'], w = (pr.wardrobe = Array.isArray(pr.wardrobe) ? [...pr.wardrobe] : []); if (!w.includes(id)) w.push(id); more.wear = id; }
  if (what.lend) { lendCar(p.acc, what.lend, 24); more.cars = pr.cars; }
  send(p, { a: 'gift', ...reward(p, what), ...more, text: x[2], g: giftState(p.acc, now) });
}
export function tick(now = Date.now()) {
  for (const p of ctx.players.values()) {
    giftTime(p, 5, now);
    if (p.acc.profile.cars?.some((c) => c.until && c.until < now)) { dropLent(p.acc, now); save(p.acc); send(p, { a: 'back', cars: p.acc.profile.cars }); }
  }
}
// выдать и сразу записать, чтобы сохранение, которое уже летит, вещи не стёрло
export function reward(p, g) { const o = give(p, g); if (g.inv) p.invAt = Date.now(); save(p.acc); if (g.vc) push(p); return { money: o.money, inv: o.inv, exp: g.exp, text: prizeText(g) }; }

// то, что сервер знает сам, игра подделать не может
const PROOF = { licence: (pr) => !!pr.licenses?.car, car: (pr) => ownCars({ profile: pr }) > 0 };

export function startMsg(p, m, now = Date.now()) {
  const s = mine(p.acc);
  if (m.a === 'gift') { if (now - (p.gfAt || 0) < 900) return; p.gfAt = now; return takeGift(p, now); }
  if (m.a === 'gifts') return send(p, { a: 'gifts', g: giftState(p.acc, now) });
  if (m.a === 'step') {
    const q = STEPS[s.q]; if (!q || q.k !== m.k) return send(p, { a: 'state', ...startState(p.acc) });
    if (now - (p.nbAt || 0) < 1500 || (PROOF[q.k] && !PROOF[q.k](p.acc.profile))) return; p.nbAt = now;
    s.q++; send(p, { a: 'step', q: s.q, ...reward(p, q.prize) });
  }
}
