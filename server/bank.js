// Банк: срочный депозит и кредит — как в Arizona, проценты капают за каждый PayDay (30 минут игры).
// Сервер считает периоды по playedMin из сохранений (а он не растёт быстрее реальной игры), клиент счета не трогает.
let ctx = null, dirty = false;
import { stProxy } from './db.js';
const _fb = {};
const S = stProxy(() => ctx?.st?.('bank') || _fb); // счета текущего мира
const int = (v, lo, hi, d = lo) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.floor(Number(v)))) : d);
export const PAY_MIN = 30, DEP_RATE = 0.004, DEP_CAP = 2500, CR_RATE = 0.01, WANT_OVER = 150000, WANT_MAX = 5, PERIODS_CAP = 96;
export const loanLimit = (level) => 20000 + Math.max(1, int(level, 1, 200, 1)) * 10000; // лимит кредита растёт с уровнем
const flush = () => { if (dirty) { dirty = false; ctx.db.putKV('bank', S).catch(() => {}); } };
const touch = () => { dirty = true; };
const stOf = (acc) => { const k = ctx.key(acc.name); return S[k] ||= { dep: 0, prin: 0, left: 0, debt: 0, lastP: int(acc.profile.playedMin, 0, 1e9, 0) }; };

// чистые начисления за периоды PayDay — вынесены отдельно для тестов
export function accrueSt(st, playedMin) {
  let periods = Math.floor((playedMin - st.lastP) / PAY_MIN);
  if (!(periods > 0)) return { periods: 0, depInt: 0, crInt: 0, wantUp: 0 };
  periods = Math.min(periods, PERIODS_CAP);
  st.lastP += periods * PAY_MIN;
  let depInt = 0, crInt = 0, wantUp = 0;
  for (let i = 0; i < periods; i++) {
    if (st.dep > 0) { const v = Math.min(DEP_CAP, Math.round(st.dep * DEP_RATE)); st.dep += v; depInt += v; if (st.left > 0) st.left--; }
    if (st.debt > 0) { const v = Math.round(st.debt * CR_RATE); st.debt += v; crInt += v; if (st.debt > WANT_OVER) wantUp++; }
  }
  return { periods, depInt, crInt, wantUp };
}

// начислить проценты игроку по его наигранному времени; зовётся из сохранения профиля на сервере
export function bankAccrue(acc, playedMin) {
  const st = stOf(acc), r = accrueSt(st, playedMin);
  if (r.periods > 0) touch();
  return { ...r, dep: st.dep, prin: st.prin, left: st.left, debt: st.debt };
}

export const bankState = (acc) => { const st = stOf(acc); return { dep: st.dep, prin: st.prin, left: st.left, debt: st.debt, limit: loanLimit(acc.profile.level), depRate: DEP_RATE, crRate: CR_RATE }; };
export const bankRenamed = (old, name) => { const a = ctx.key(old), b = ctx.key(name); if (S[a]) { S[b] = S[a]; delete S[a]; touch(); } };

const save = (acc) => ctx.db.putAccount(ctx.key(acc.name), acc);
const send = (p, m) => ctx.send(p, { t: 'bank', ...m });
const rub = (n) => '$' + Number(n).toLocaleString('ru-RU');

export function bankMsg(p, m) {
  const acc = p.acc, pr = acc.profile, st = stOf(acc);
  const reply = (extra = {}) => send(p, { ...bankState(acc), bank: pr.bank, cash: pr.cash, ...extra });
  if (m.a === 'state') return reply();
  if (m.a === 'dep') { // срочный вклад: деньги лежат на счёте банка, срок — в PayDay
    const sum = int(m.sum, 0, 1e8), term = m.term === 30 ? 30 : 10;
    if (st.dep > 0) return reply({ err: 'Депозит уже открыт. Сначала снимите его' });
    if (sum < 1000) return reply({ err: 'Минимальный вклад — $1 000' });
    if ((Number(pr.bank) || 0) < sum) return reply({ err: `На счёте нет ${rub(sum)}` });
    pr.bank -= sum; st.dep = sum; st.prin = sum; st.left = term; touch(); save(acc);
    return reply({ ok: `Депозит ${rub(sum)} на ${term} PayDay под ${(DEP_RATE * 100).toFixed(1)}% за PayDay` });
  }
  if (m.a === 'depOut') { // досрочно возвращают только вложенное — проценты сгорают, как в Arizona
    if (!st.dep) return reply({ err: 'Депозит не открыт' });
    const full = st.left <= 0, pay = full ? st.dep : st.prin, lost = full ? 0 : Math.max(0, st.dep - st.prin);
    pr.bank = (Number(pr.bank) || 0) + pay; st.dep = 0; st.prin = 0; st.left = 0; touch(); save(acc);
    return reply({ ok: `Депозит снят: ${rub(pay)} на счёт${lost ? ` (досрочно: проценты ${rub(lost)} сгорели)` : ''}` });
  }
  if (m.a === 'loan') { // кредит сразу на счёт; проценты и розыск за большой долг — в начислениях выше
    const sum = int(m.sum, 0, 1e8), lim = loanLimit(pr.level);
    if (st.debt > 0) return reply({ err: `Сначала погасите текущий кредит: долг ${rub(st.debt)}` });
    if (sum < 1000) return reply({ err: 'Минимальный кредит — $1 000' });
    if (sum > lim) return reply({ err: `Ваш лимит в банке: ${rub(lim)}` });
    pr.bank = (Number(pr.bank) || 0) + sum; st.debt = sum; touch(); save(acc);
    return reply({ ok: `Кредит ${rub(sum)} зачислен на счёт. Ставка ${CR_RATE * 100}% за PayDay` });
  }
  if (m.a === 'repay') {
    if (!st.debt) return reply({ err: 'У вас нет кредита' });
    const sum = Math.min(int(m.sum, 0, 1e8), st.debt, Math.max(0, Math.floor(Number(pr.bank) || 0)));
    if (sum < 1) return reply({ err: 'На счёте нет денег для погашения' });
    pr.bank -= sum; st.debt -= sum; touch(); save(acc);
    return reply({ ok: `Погашено ${rub(sum)}. Остаток долга: ${rub(st.debt)}` });
  }
}

export async function initBank(c) { ctx = c; Object.assign(S, (await c.db.getKV('bank')) || {}); setInterval(flush, 15000); }
