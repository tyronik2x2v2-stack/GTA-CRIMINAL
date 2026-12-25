// Наставники: опытный игрок помогает новичку. За время, проведённое рядом, и за 3 уровень новичка награду получают оба.
// Время считает сервер по местам игроков, поэтому клиент ничего приписать не может.
import { give, push, showLook } from './donate.js';

export const PUPIL = 3, MENTOR = 4, NEED = 20, SLOT = 10, DAY_MIN = 60, MAX = 3, NEAR = 80; // до какого уровня ученик; с какого наставник; минут вместе до выпуска; за сколько минут платят; минут в день; учеников сразу; метров
export const PAY = { pupil: { money: 1000 }, mentor: { money: 1500 } }, DONE = { pupil: { money: 3000, inv: { medkit: 2 } }, mentor: { money: 8000, vc: 60 } };
export const GOALS = [[3, { vip: [1, 7] }, 'VIP Silver на 7 дней'], [10, { vc: 1000 }, '1 000 VC']]; // выпущено учеников → награда
const IDLE = 150000, WANT = 15 * 60000, TICK = 15000, day = (now) => Math.floor((now + 3 * 36e5) / 864e5);

let ctx = null;
export function initMentors(c) { ctx = c; setInterval(() => mentorsTick().catch((e) => console.error('[наставники]', e.message)), TICK).unref(); } // { db, players, send, key, getAcc, byName }
const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc), send = (p, m) => ctx.send(p, { t: 'mt', ...m }), level = (acc) => Number(acc?.profile?.level) || 1, mine = (acc) => (acc.mt ||= {});
const rows = (acc) => (mine(acc).l ||= []), active = (acc) => rows(acc).filter((x) => !x.done), idOf = (acc) => acc.created || 0, online = (n) => (n ? ctx.byName(n) : null), accOf = async (n) => online(n)?.acc || await ctx.getAcc(n);
const isPupil = (acc) => { const m = mine(acc); return m.by ? !m.done : !m.done && level(acc) < PUPIL; }, isMentor = (acc) => !isPupil(acc) && level(acc) >= MENTOR, wants = (p, now) => now - (p.mtWant || -1e12) < WANT;
const rowOf = (who, acc) => { const r = active(who).find((x) => x.id === idOf(acc)); if (r) r.n = acc.name; return r; };
const seekers = (p, now) => [...ctx.players.values()].filter((q) => q !== p && isPupil(q.acc) && !mine(q.acc).by).map((q) => ({ id: q.id, n: q.acc.name, lvl: level(q.acc), want: wants(q, now) ? 1 : undefined })).sort((a, b) => (b.want || 0) - (a.want || 0)).slice(0, 20);

export function mentorState(p, now = Date.now()) {
  const acc = p.acc, m = mine(acc), news = m.news; delete m.news; const s = { n: m.n || 0, news };
  if (isPupil(acc)) return { ...s, role: 'pupil', by: m.by || null, on: online(m.by)?.id, min: Math.floor(m.min || 0), today: m.day === day(now) ? Math.floor(m.dm || 0) : 0, want: wants(p, now) ? 1 : undefined, free: [...ctx.players.values()].filter((q) => q !== p && isMentor(q.acc) && active(q.acc).length < MAX).length };
  const l = rows(acc).filter((x) => !x.done).map((x) => ({ n: x.n, id: x.id, min: Math.floor(x.min || 0), on: online(x.n)?.id, lvl: online(x.n) ? level(online(x.n).acc) : undefined }));
  return { ...s, role: isMentor(acc) ? 'mentor' : null, l, list: isMentor(acc) ? seekers(p, now) : [] };
}
const state = (p, now, m = {}) => p && send(p, { a: 'state', ...m, st: mentorState(p, now) });

// выдать; если игрока нет в сети, деньги ждут его в банке, а новость — до входа
function award(acc, g, text) {
  const q = online(acc.name), money = g.money || 0;
  if (q) { const o = give(q, g); if (money) q.moneyAt = Date.now(); if (g.inv) q.invAt = Date.now(); save(acc); if (g.vc || g.vip) push(q); send(q, { a: 'got', money: o.money, inv: o.inv, text, st: mentorState(q) }); return; }
  give({ acc }, { ...g, money: 0 }); acc.profile.bank = (Number(acc.profile.bank) || 0) + money; (mine(acc).news ||= []).push(text + (money ? ' Деньги — в банке.' : '')); save(acc);
}
// почему эти двое не могут стать учеником и наставником; null — могут
function wrong(p, q) {
  if (!isMentor(p.acc)) return `Наставником можно стать с ${MENTOR} уровня`; if (active(p.acc).length >= MAX) return `Учеников сразу может быть не больше ${MAX}`;
  if (!q || q === p) return 'Игрок не найден'; if (!isPupil(q.acc)) return 'Этот игрок уже не новичок'; if (mine(q.acc).by) return 'У него уже есть наставник';
  if ([p.acc.ip, p.acc.lastIp, p.ip].some((x) => x && [q.acc.ip, q.acc.lastIp, q.ip].includes(x)) && mine(p.acc).same) return 'С одного адреса можно взять только одного ученика'; return null;
}
function pair(p, q, now) {
  if ([p.acc.ip, p.acc.lastIp, p.ip].some((x) => x && [q.acc.ip, q.acc.lastIp, q.ip].includes(x))) mine(p.acc).same = 1; // иначе награду собирают со своих же аккаунтов
  const m = mine(q.acc); m.by = p.acc.name; m.min = 0; rows(p.acc).push({ n: q.acc.name, id: idOf(q.acc), min: 0 }); q.mtWant = undefined; q.mtAsk = null; save(p.acc); save(q.acc); state(p, now, { new: q.acc.name }); state(q, now, { mentor: p.acc.name });
}

export const mentorsMsg = (p, m, now) => run(p, m, now).catch((e) => console.error('[наставники]', e.message));
async function run(p, m, now = Date.now()) {
  const acc = p.acc, my = mine(acc), bad = (err) => send(p, { err }); if (m.a === 'state') return state(p, now);
  if (now - (p.mtAt || 0) < 700) return; p.mtAt = now;
  if (m.a === 'ask') { // новичок зовёт наставника
    if (!isPupil(acc)) return bad(`Наставник помогает до ${PUPIL} уровня`); if (my.by) return bad(`Ваш наставник — ${my.by}`); const again = wants(p, now) && now - p.mtWant < 60000; p.mtWant = now; let n = 0;
    for (const q of ctx.players.values()) if (q !== p && isMentor(q.acc) && active(q.acc).length < MAX) { n++; if (!again) state(q, now, { ask: acc.name, id: p.id }); } return state(p, now, { asked: n });
  }
  if (m.a === 'take') { // наставник берёт ученика: сразу, если новичок сам просил, иначе спросить его
    const q = ctx.players.get(Number(m.id)), why = wrong(p, q); if (why) return bad(why); if (wants(q, now)) return pair(p, q, now); if (now - (q.mtAsk?.at || 0) < 20000) return bad('Ему уже предложили помощь, подождите');
    q.mtAsk = { id: p.id, at: now }; send(q, { a: 'offer', id: p.id, n: acc.name }); return send(p, { a: 'sent', n: q.acc.name });
  }
  if (m.a === 'yes' || m.a === 'no') { const a = p.mtAsk, q = a && ctx.players.get(a.id); p.mtAsk = null; if (!q || now - a.at > 60000) return m.a === 'yes' ? bad('Приглашение уже не действует') : undefined; if (m.a === 'no') return send(q, { err: `${acc.name} пока справляется сам` }); const why = wrong(q, p); return why ? bad(why) : pair(q, p, now); }
  if (m.a === 'where') { // где сейчас ученик или наставник
    const q = ctx.players.get(Number(m.id)); if (!q || !(my.by === q.acc.name && !my.done) && !rowOf(acc, q.acc)) return bad('Он сейчас не в игре'); return send(p, { a: 'where', n: q.acc.name, x: Math.round(q.x), z: Math.round(q.z), in: q.i ? 1 : undefined });
  }
  if (m.a === 'msg') { // короткое сообщение ученику или наставнику, где бы он ни был
    const q = ctx.players.get(Number(m.id)), x = String(m.x ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 140); if (!x) return; if (!q || !(my.by === q.acc.name && !my.done) && !rowOf(acc, q.acc)) return bad('Он сейчас не в игре');
    if (ctx.muted?.(p)) return bad('У вас мут: писать нельзя'); send(q, { a: 'msg', id: p.id, n: acc.name, x }); return send(p, { a: 'msg', me: 1, n: q.acc.name, x });
  }
  if (m.a === 'quit') { // ученик уходит от наставника
    if (!my.by || my.done) return; const who = await accOf(my.by); if (!my.by) return; delete my.by; my.min = 0; if (who) { mine(who).l = rows(who).filter((x) => x.done || x.id !== idOf(acc)); save(who); state(online(who.name), now, { left: acc.name }); } save(acc); return state(p, now);
  }
  if (m.a === 'drop') { // наставник отпускает ученика
    const r = active(acc).find((x) => x.id === Number(m.id)); if (!r) return; my.l = rows(acc).filter((x) => x !== r); save(acc); state(p, now); const q = await accOf(r.n); if (!q || idOf(q) !== r.id || mine(q).by !== acc.name || mine(q).done) return; delete mine(q).by; mine(q).min = 0; save(q); state(online(q.name), now, { left: acc.name });
  }
}

// раз в 15 секунд: кто рядом со своим наставником и не стоит на месте
export async function mentorsTick(now = Date.now(), sec = TICK / 1000) {
  for (const p of [...ctx.players.values()]) {
    const m = mine(p.acc); if (!m.by || m.done) continue; let q = online(m.by);
    if (!q && now - (p.mtWho || 0) > 300000) { p.mtWho = now; const w = await ctx.getAcc(m.by); if (w && w.name !== m.by) { m.by = w.name; q = online(m.by); } } // наставник сменил ник
    const r = q && rowOf(q.acc, p.acc); if (q && !r) { delete m.by; m.min = 0; save(p.acc); state(p, now); continue; } // наставник отпустил, пока его ник менялся
    const busy = (x) => x.movedAt && now - x.movedAt < IDLE; if (m.day !== day(now)) { m.day = day(now); m.dm = 0; }
    if (r && busy(p) && busy(q) && Math.hypot(p.x - q.x, p.z - q.z) < NEAR) {
      const was = m.dm; m.min = (m.min || 0) + sec / 60; m.dm += sec / 60; r.min = m.min;
      if (was < DAY_MIN && Math.floor(m.dm / SLOT + 1e-6) > Math.floor(was / SLOT + 1e-6)) { award(p.acc, PAY.pupil, `${SLOT} минут с наставником: $1 000`); award(q.acc, PAY.mentor, `${SLOT} минут с учеником ${p.acc.name}: $1 500`); }
    }
    if (level(p.acc) < PUPIL || (m.min || 0) < NEED - 1e-6) continue; m.done = 1; award(p.acc, DONE.pupil, `Обучение закончено! $3 000 и 2 аптечки. Ваш наставник — ${m.by}`);
    const who = q?.acc || await ctx.getAcc(m.by); if (!who) continue; const w = mine(who), row = rowOf(who, p.acc); if (row) { row.done = 1; row.min = Math.floor(row.min); } w.l = [...active(who), ...rows(who).filter((x) => x.done).slice(-10)]; w.n = (w.n || 0) + 1;
    award(who, DONE.mentor, `Ваш ученик ${p.acc.name} дошёл до ${PUPIL} уровня: $8 000 и 60 VC`); const g = GOALS.find((x) => x[0] === w.n); if (g) award(who, g[1], `Выпущено учеников: ${w.n}. Награда: ${g[2]}`); if (q && w.n === 1) showLook(q);
  }
}
