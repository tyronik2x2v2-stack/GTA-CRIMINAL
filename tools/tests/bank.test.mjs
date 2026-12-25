// Банк по-аризонски: срочный депозит и кредит. Проценты капают за PayDay-периоды (30 минут игры),
// время для сервера — наигранные минуты из сохранений; проверяем чистую логику начислений.
import test from 'node:test';
import assert from 'node:assert/strict';

const { accrueSt, loanLimit, DEP_RATE, DEP_CAP, CR_RATE, WANT_OVER, PAY_MIN } = await import('../../server/bank.js');

const st = (o = {}) => ({ dep: 0, prin: 0, left: 0, debt: 0, lastP: 0, ...o });

test('периоды: проценты только за полные 30 минут игры', () => {
  const s = st({ dep: 100000, prin: 100000, left: 10 });
  assert.equal(accrueSt(s, 29).periods, 0);
  assert.equal(s.dep, 100000);
  const r = accrueSt(s, 30);
  assert.equal(r.periods, 1);
  assert.equal(r.depInt, Math.round(100000 * DEP_RATE));
  assert.equal(s.left, 9);
  assert.equal(s.lastP, 30);
});

test('депозит: проценты 0,4% за PayDay, но не больше $2500 за период', () => {
  const s = st({ dep: 10000000, prin: 10000000, left: 30 });
  const r = accrueSt(s, 90);
  assert.equal(r.periods, 3);
  assert.equal(r.depInt, DEP_CAP * 3);
  assert.equal(s.dep, 10000000 + DEP_CAP * 3);
});

test('кредит: долг растёт на 1% за PayDay; большой долг даёт розыск', () => {
  const s = st({ debt: 200000 });
  const r = accrueSt(s, 60);
  assert.equal(r.crInt, 2000 + 2020);
  assert.equal(s.debt, 204020);
  assert.equal(r.wantUp, 2); // долг больше $150 000 — звезда за каждый период
  assert.ok(s.debt > WANT_OVER);
});

test('кредит маленький: процентов больше, розыска нет', () => {
  const s = st({ debt: 10000 });
  const r = accrueSt(s, 30);
  assert.equal(r.crInt, Math.round(10000 * CR_RATE));
  assert.equal(r.wantUp, 0);
});

test('дальше 96 периодов за раз не начисляем: остаток подождёт следующего сохранения', () => {
  const s = st({ dep: 100000, prin: 100000, left: 90 });
  const r = accrueSt(s, PAY_MIN * 200);
  assert.equal(r.periods, 96);
  assert.equal(s.lastP, PAY_MIN * 96);
});

test('лимит кредита растёт с уровнем: 1 уровень — $30 000, 10 — $120 000', () => {
  assert.equal(loanLimit(1), 30000);
  assert.equal(loanLimit(10), 120000);
  assert.equal(loanLimit(0), 30000);
});
