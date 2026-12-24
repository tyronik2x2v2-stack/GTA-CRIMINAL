// Приведи друга: новичок называет ник того, кто его позвал, и когда доходит до 3 уровня, награду получают оба.
import { give, push, don } from './donate.js';
import { prizeText } from './firststeps.js';

export const LEVEL = 3, DAYS = 14, MAX = 30; // до какого уровня играть; сколько дней после регистрации можно назвать друга; сколько друзей оплачивается
export const WELCOME = { money: 1000, inv: { medkit: 1 } }, GROWN = { money: 5000, vc: 50 }, FRIEND = { money: 10000, vc: 100 };
// сколько друзей дошло до 3 уровня → ещё награда
export const GOALS = [[3, { vip: [1, 7] }, 'VIP Silver на 7 дней'], [5, { acc: 'pack' }, 'Рюкзак: +15 кг в инвентаре'], [10, { acc: 'wings' }, 'Крылья ангела'], [20, { vc: 1000 }, '1 000 VC']];

let ctx = null;
export function initFriends(c) { ctx = c; setInterval(() => friendsTick().catch((e) => console.error('[друзья]', e.message)), 7000).unref(); } // { db, players, send, key, getAcc, byName }
const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc), send = (p, m) => ctx.send(p, { t: 'fr', ...m }), level = (acc) => Number(acc?.profile?.level) || 1;
const mine = (acc) => (acc.fr ||= { l: [], n: 0 }); // l — кого позвал: [ник, дошёл ли до 3 уровня], n — сколько дошло
export const canName = (acc, now = Date.now()) => !acc.ref && level(acc) < LEVEL && now - (acc.created || now) < DAYS * 864e5;
export function friendsState(acc, now = Date.now()) { const f = mine(acc), news = f.news; delete f.news; return { can: canName(acc, now), by: acc.ref?.by || null, done: !!acc.ref?.done, l: f.l, n: f.n, news }; }

// выдать игроку, который может быть и не в сети: деньги тогда ждут его в банке
function award(acc, g, text) {
  const q = ctx.byName(acc.name); let r = { ...g }; if (g.acc && don(acc).acc.includes(g.acc)) r = { ...r, acc: undefined, vc: (r.vc || 0) + 300 };
  if (q) { const o = give(q, r); if (r.money) q.moneyAt = Date.now(); if (r.inv) q.invAt = Date.now(); save(acc); push(q); send(q, { a: 'got', money: o.money, inv: o.inv, text, st: friendsState(acc) }); return; }
  const bank = r.money || 0; give({ acc }, { ...r, money: 0 }); acc.profile.bank = (Number(acc.profile.bank) || 0) + bank; (mine(acc).news ||= []).push(text + (bank ? ' Деньги — в банке.' : '')); save(acc);
}

export const friendsMsg = (p, m, now) => run(p, m, now).catch((e) => console.error('[друзья]', e.message));
async function run(p, m, now = Date.now()) {
  const acc = p.acc, bad = (err) => send(p, { err }); if (m.a === 'state') return send(p, { a: 'state', st: friendsState(acc, now) });
  if (m.a !== 'name' || now - (p.frAt || 0) < 1500) return; p.frAt = now;
  if (acc.ref) return bad(`Вы уже назвали друга: ${acc.ref.by}`); if (!canName(acc, now)) return bad(`Назвать друга можно до ${LEVEL} уровня и в первые ${DAYS} дней`);
  const name = String(m.n ?? '').trim().replace(/\s+/g, '_').slice(0, 24); if (!name) return bad('Впишите ник друга'); const who = await ctx.getAcc(name); if (acc.ref) return; // пока искали, пришёл второй запрос
  if (!who) return bad(`Игрока ${name} на сервере нет`); if (ctx.key(who.name) === ctx.key(acc.name)) return bad('Себя пригласить нельзя'); if ((who.created || 0) > (acc.created || now)) return bad('Друг должен быть на сервере раньше вас');
  const f = mine(who); if (f.l.length >= MAX * 2) return bad('У этого игрока уже слишком много друзей'); // один адрес — один друг: иначе награду собирают со своих же аккаунтов
  const ip = [who.ip, who.lastIp].includes(acc.ip) || [who.ip, who.lastIp].includes(p.ip); if (ip && f.same) return bad('С одного адреса награда даётся только за одного друга'); if (ip) f.same = 1;
  acc.ref = { by: who.name, at: now }; f.l.push([acc.name, 0]); const o = give(p, WELCOME); p.invAt = now; p.moneyAt = now; save(acc); save(who);
  send(p, { a: 'got', money: o.money, inv: o.inv, text: `Вас позвал ${who.name}. Подарок: ${prizeText(WELCOME)}. На ${LEVEL} уровне — ещё ${prizeText(GROWN)}`, st: friendsState(acc, now) });
  const q = ctx.byName(who.name); if (q) send(q, { a: 'joined', name: acc.name, st: friendsState(who, now) });
}
// новичок дошёл до 3 уровня
export async function friendsTick() {
  for (const p of [...ctx.players.values()]) {
    const r = p.acc.ref; if (!r || r.done || level(p.acc) < LEVEL) continue; r.done = 1; award(p.acc, GROWN, `Вы дошли до ${LEVEL} уровня: ${prizeText(GROWN)}. Спасибо, что пришли с другом!`);
    const who = await ctx.getAcc(r.by); if (!who) continue; const f = mine(who), row = f.l.find((x) => x[0] === p.acc.name); if (row) row[1] = 1; if (++f.n > MAX) { save(who); continue; }
    award(who, FRIEND, `Ваш друг ${p.acc.name} дошёл до ${LEVEL} уровня: ${prizeText(FRIEND)}.`); const g = GOALS.find((x) => x[0] === f.n); if (g) award(who, g[1], `Друзей на сервере: ${f.n}. Награда: ${g[2]}.`);
  }
}
