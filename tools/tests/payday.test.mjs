// PayDay: серверное расписание (слоты 30 мин), ручная выдача владельцем и выходные ×2 по Москве.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { weekendX2 } from '../../server/world.js';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const server = read('../../server/server.js');
const net = read('../../www/js/net.js');
const gameplay = read('../../www/js/gameplay.js');
const panel = read('../../www/js/adminpanel.js');

test('выходные ×2: пятница 00:00 — понедельник 00:00 по Москве', () => {
  const U = (y, m, d, h = 7, min = 0) => Date.UTC(y, m, d, h, min);
  assert.equal(weekendX2(U(2026, 11, 25)), true, 'пт 10:00 МСК');
  assert.equal(weekendX2(U(2026, 11, 26, 12)), true, 'сб');
  assert.equal(weekendX2(U(2026, 11, 27, 20, 59)), true, 'вс 23:59 МСК');
  assert.equal(weekendX2(U(2026, 11, 27, 21, 0)), false, 'пн 00:00 МСК — конец');
  assert.equal(weekendX2(U(2026, 11, 24)), false, 'чт');
  assert.equal(weekendX2(U(2026, 11, 24, 21, 30)), true, 'чт 21:30 UTC = пт 00:30 МСК — начало');
  assert.equal(weekendX2(U(2026, 11, 28)), false, 'пн');
});

test('ручной PayDay: команда владельца, выплата без сдвига расписания', () => {
  assert.ok(server.includes("case 'payday':"), '/payday на сервере');
  assert.ok(server.includes("broadcast({ t: 'payday' })"), 'рассылка всем онлайн');
  assert.ok(net.includes("case 'payday': G.gp?.paydayNow()"), 'клиент получает выплату');
  assert.ok(gameplay.includes('paydayNow()'), 'метод ручной выплаты');
  assert.ok(!gameplay.slice(gameplay.indexOf('paydayNow()'), gameplay.indexOf('paydayNow()') + 200).includes('paySlot'), 'paydayNow не трогает слот');
  assert.ok(panel.includes("G.net?.cmd('payday', [])"), 'кнопка в панели владельца');
});

test('расписание: слоты каждые 30 минут по эпохе, флаг x2 приходит с сервера', () => {
  assert.ok(gameplay.includes('Math.floor(Date.now() / (this.PAY_EVERY * 60000))'), 'слот по часам, а не по playedMin');
  assert.ok(gameplay.includes('p.paySlot = slot'), 'слот запоминается после выплаты');
  assert.ok(gameplay.includes('if (G.serverWorld?.x2)'), 'удвоение по серверному флагу');
  assert.ok(net.includes('x2: m.x2 ? 1 : 0'), 'флаг x2 в мировом пакете');
  assert.ok(server.includes('np.paySlot'), 'сервер ограничивает номер слота');
});
