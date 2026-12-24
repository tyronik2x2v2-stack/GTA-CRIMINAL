// Новичок: шаги первого дня. Порядок и награды решает сервер, игра только сообщает, что шаг сделан.
import { give, push } from './donate.js';
import { STEPS, prizeText } from './firststeps.js';

let ctx = null;
export function initStart(c) { ctx = c; } // { db, send, key }
const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc);
const send = (p, m) => ctx.send(p, { t: 'nb', ...m });

// q — номер шага. Кто уже давно играет, первый день не проходит
export function mine(acc) { return (acc.nb ||= { q: (acc.profile?.level || 1) > 3 ? STEPS.length : 0 }); }
export const startState = (acc) => ({ q: mine(acc).q });
// выдать и сразу записать, чтобы сохранение, которое уже летит, вещи не стёрло
export function reward(p, g) { const o = give(p, g); if (g.inv) p.invAt = Date.now(); save(p.acc); if (g.vc) push(p); return { money: o.money, inv: o.inv, exp: g.exp, text: prizeText(g) }; }

// то, что сервер знает сам, игра подделать не может
const PROOF = { licence: (pr) => !!pr.licenses?.car, car: (pr) => (pr.cars || []).length > 0 };

export function startMsg(p, m, now = Date.now()) {
  const s = mine(p.acc);
  if (m.a === 'step') {
    const q = STEPS[s.q]; if (!q || q.k !== m.k) return send(p, { a: 'state', ...startState(p.acc) });
    if (now - (p.nbAt || 0) < 1500 || (PROOF[q.k] && !PROOF[q.k](p.acc.profile))) return; p.nbAt = now;
    s.q++; send(p, { a: 'step', q: s.q, ...reward(p, q.prize) });
  }
}
