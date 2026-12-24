// Обрыв связи: сделанное без сервера не теряется, не засчитывается дважды и не затирает то, что изменил сервер
import test from 'node:test';
import assert from 'node:assert/strict';
import { Resume, merge } from '../../www/js/resume.js';

const store = new Map(); globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const copy = (v) => JSON.parse(JSON.stringify(v)), fresh = () => ({ name: 'Ivan_Petrov', cash: 1000, bank: 500, level: 3, exp: 2, playedMin: 10, health: 90, house: null, inv: { burger: 2 }, weapons: { pistol: 30 }, cars: [{ id: 1, model: 'vaz2107', fuel: 40 }], pos: null });
// игра и сервер: save доходит до сервера, lose — уходит, но теряется в дороге
const pair = (s = fresh()) => {
  const x = { s, r: new Resume('ws://x'), p: copy(s) }; x.r.base(s);
  const out = () => { x.p.pos = { x: -5, y: 1, z: -7 }; x.r.stamp(x.p); return copy(x.p); };
  x.save = () => { const c = out(); x.s = { ...c, cash: Math.floor(c.cash), bank: Math.floor(c.bank) }; }; x.lose = () => { out(); };
  x.back = (o) => { const j = x.r.join(copy(x.s), x.p, { room: 60000, ...o }); x.r.base(x.s); if (j) x.p = { ...x.p, ...copy(j.profile) }; else x.p = { ...x.p, ...copy(x.s) }; return j; }; return x;
};

test('заработок и траты во время обрыва остаются', () => {
  const x = pair(); x.save(); x.p.cash += 700; x.p.inv.burger = 0; x.p.inv.water = 3; x.p.level = 4; x.p.exp = 0; x.p.weapons = { pistol: 12 }; const j = x.back();
  assert.deepEqual([x.p.cash, x.p.bank, x.p.inv, x.p.level, x.p.exp, x.p.weapons, j.gain], [1700, 500, { burger: 0, water: 3 }, 4, 0, { pistol: 12 }, 700]); assert.equal(x.p.pos.x, -5);
});
test('сохранение дошло, а игра об этом не знает: дважды не засчитывается', () => { const x = pair(); x.save(); x.p.cash += 300; x.save(); x.p.cash += 50; x.back(); assert.equal(x.p.cash, 1350); x.back(); assert.equal(x.p.cash, 1350); });
test('последние сохранения потерялись в дороге: изменения всё равно на месте', () => { const x = pair(); x.save(); x.p.cash += 300; x.lose(); x.p.cash += 50; x.lose(); x.back(); assert.equal(x.p.cash, 1350); });
test('пока игрока не было, сервер зачислил продажу на рынке: складывается', () => { const x = pair(); x.save(); x.p.cash -= 400; x.s.bank += 9500; x.back(); assert.deepEqual([x.p.cash, x.p.bank], [600, 10000]); });
test('сделка через сервер до обрыва: деньги не списываются второй раз', () => {
  const x = pair(); x.save(); const c = { id: 2, model: 'vesta', fuel: null }; x.s.cash -= 800; x.s.cars.push(c); x.r.tied(x.p, () => { x.p.cash -= 800; x.p.cars = copy(x.s.cars); }); x.p.cash += 100; x.p.cars[0].fuel = 11; x.back({ owned: true });
  assert.equal(x.p.cash, 300); assert.deepEqual(x.p.cars, [{ id: 1, model: 'vaz2107', fuel: 11 }, c]);
});
test('ответ сервера о сделке не дошёл: берётся с сервера', () => { const x = pair(); x.save(); x.s.cash -= 800; x.s.cars.push({ id: 2, model: 'vesta' }); x.p.cash += 100; x.back({ owned: true }); assert.equal(x.p.cash, 300); assert.equal(x.p.cars.length, 2); });
test('машину, купленную мимо сервера, новый сервер не признаёт, старый хранит', () => { for (const [owned, n] of [[true, 1], [false, 2]]) { const x = pair(); x.save(); x.p.cars.push({ model: 'vesta' }); x.back({ owned }); assert.equal(x.p.cars.length, n); } });
test('перевод игроку: не дошёл — деньги вернулись, дошёл — нет', () => {
  for (const [way, cash, back] of [['lose', 1000, 200], ['save', 800, 0]]) { const x = pair(); x.save(); x.p.cash -= 200; x[way](); x.r.undo({ bank: 200 }); const j = x.back(); assert.deepEqual([x.p.cash + x.p.bank - 500, j.back], [cash, back]); }
});
test('дом и имя — только с сервера', () => { const x = pair({ ...fresh(), house: 7 }); x.save(); x.p.house = null; x.p.name = 'Other_Name'; x.back(); assert.deepEqual([x.p.house, x.p.name], [7, 'Ivan_Petrov']); });
test('отклонённые деньги не возвращаются при переподключении', () => { const x = pair(); x.save(); x.p.cash += 9e6; x.lose(); x.r.tied(x.p, () => { x.p.cash = 1000; x.p.bank = 500; }, true); x.s.pos = copy(x.p.pos); x.p.cash += 20; x.back(); assert.equal(x.p.cash, 1020); });
test('прибавка не больше предела сервера, остальное сохраняется', () => { const x = pair(); x.save(); x.p.cash += 50000; x.p.bank += 20000; x.p.inv.burger = 5; const j = x.back({ room: 60000 }); assert.equal(j.lost, 10000); assert.deepEqual([x.p.cash + x.p.bank, x.p.inv.burger], [61500, 5]); });
test('игру закрыли без связи: при входе прогресс возвращается один раз', () => {
  const x = pair(); x.save(); x.p.cash += 250; x.r.store(x.p); const s = x.s;
  const enter = (srv, url = 'ws://x') => { const r = new Resume(url), l = r.load(srv); return l && r.join(copy(srv), l, {}).profile.cash; };
  assert.equal(enter(s), 1250); assert.equal(enter(s), 1250, 'запись держится, пока сервер не получил новое сохранение'); assert.equal(enter(s, 'ws://y'), null, 'другой сервер'); assert.equal(enter({ ...s, name: 'Other_Name' }), null, 'другой игрок');
  assert.equal(enter({ ...s, cash: 1250, pos: { sv: 'новое' } }), null); assert.equal(enter(s), null, 'после нового сохранения запись стирается');
});
test('играл с другого устройства: побеждает сервер', () => { const x = pair(); x.save(); x.p.cash += 250; x.s = { ...x.s, cash: 40, pos: { x: 1, sv: 'чужое' } }; assert.equal(x.back(), null); assert.equal(x.p.cash, 40); });
test('случайные цепочки: итог всегда равен сумме всего, что произошло', () => {
  let seed = 7; const rnd = (n) => (seed = (seed * 16807) % 2147483647) % n;
  for (let run = 0; run < 300; run++) {
    const x = pair(); let want = x.p.cash + x.p.bank;
    for (let i = 0; i < 30; i++) {
      const d = rnd(90) - 30; switch (rnd(6)) {
        case 0: case 1: x.p.cash += d; want += d; break; case 2: x.save(); break; case 3: x.lose(); break;
        case 4: x.save(); x.s.bank += d; want += d; if (rnd(2)) x.r.tied(x.p, () => { x.p.bank += d; }); else x.back(); break; // ответ дошёл или связь оборвалась раньше
        default: x.back(); if (rnd(2)) x.save();
      }
    }
    x.back(); assert.equal(x.p.cash + x.p.bank, want, `цепочка ${run}`);
  }
});
test('слияние: удалённое сервером не воскресает, вещи складываются', () => { assert.deepEqual(merge({}, { ak: 5 }, { ak: 5 }), {}); assert.deepEqual(merge({ a: 3, b: 1 }, { a: 2 }, { a: 1, c: 4 }), { a: 2, b: 1, c: 4 }); });
