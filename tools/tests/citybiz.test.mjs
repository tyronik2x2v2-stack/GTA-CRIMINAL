// Бизнесы по-аризонски: новые виды, точки на сервере и карте, налоги с конфискацией.
// Серверный модуль города гоняем с фейковым окружением: покупка, налог за 30 дней, конфискация.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { TYPES, TAX_HOUR, TAX_CAP, taxOf, initCity, cityMsg, settle } = await import('../../server/city.js');
const DAY = 864e5;

test('виды бизнеса: у каждого есть цена и доход, новые — по-аризонски', () => {
  for (const [t, v] of Object.entries(TYPES)) assert.ok(v.price > 0 && v.hour > 0, t);
  assert.equal(TYPES.food.price, 90000);
  assert.equal(TYPES.casino.price, 600000);
  assert.equal(TYPES.market.price, 900000);
  assert.equal(TYPES.market.hour, 24000);
});

test('налог: доля цены в час, потолок конфискации — 30% цены', () => {
  assert.equal(taxOf({ t: 'shop' }), 120000 * TAX_HOUR);
  assert.equal(Math.round(taxOf({ t: 'market' })), 540);
  assert.equal(TAX_CAP, 0.3);
});

test('точки бизнеса: сервер и клиентская карта совпадают по числу и порядку', () => {
  const srv = JSON.parse(readFileSync(new URL('../../server/places.json', import.meta.url), 'utf8'));
  const js = readFileSync(new URL('../../www/js/gtasa-places.js', import.meta.url), 'utf8');
  const pois = [...js.matchAll(/\{"type":"([^"]+)","name":"([^"]*)","x":(-?[\d.]+),"y":([\d.]+),"z":(-?[\d.]+)/g)];
  const byType = (arr, key) => arr.reduce((m, x) => ((m[key(x)] ||= []).push(x), m), {});
  const S = byType(srv, (b) => b.t), C = byType(pois, (p) => p[1]);
  for (const t of Object.keys(TYPES)) {
    assert.equal(S[t]?.length || 0, C[t]?.length || 0, `${t}: сервер ${S[t]?.length || 0} ≠ карта ${C[t]?.length || 0}`);
    (S[t] || []).forEach((b, i) => {
      const d = Math.hypot(b.x - Number(C[t][i][3]), b.z - Number(C[t][i][5]));
      assert.ok(d < 60, `${t} ${b.id}: точка на сервере и на карте разошлись на ${d.toFixed(1)} м`);
    });
  }
  assert.equal(srv.length, 47);
});

test('конфискация: бизнес с долгом налога выше 30% цены уходит государству с выплатой', async () => {
  const accs = {};
  const db = { kv: {}, async getKV() { return null; }, async putKV() {}, async putAccount() {} };
  const sent = [];
  const players = new Map();
  await initCity({
    db, players, key: (n) => String(n).toLowerCase(),
    send: (p, m) => sent.push(m), broadcast: () => {}, sys: () => {}, push: () => {},
    getAcc: async (n) => accs[String(n).toLowerCase()] || null,
  });
  const acc = { name: 'Tester_A', profile: { name: 'Tester_A', cash: 0, bank: 200000, level: 1, playedMin: 0, jobStats: {} } };
  accs.tester_a = acc;
  const p = { acc, name: 'Tester_A', x: 1832, z: 1843, msgs: [] };
  players.set(1, p); // онлайн-владелец: конфискация платит ему сразу и шлёт сообщение
  const origSend = sent.push.bind(sent);
  // покупка магазина у его серверных координат
  cityMsg(p, { b: 'biz', a: 'buy', id: 'shop1' });
  let list = sent.filter((m) => m.a === 'biz').at(-1);
  assert.ok(list.list.find((b) => b.id === 'shop1')?.mine, 'магазин куплен');
  assert.equal(acc.profile.bank, 200000 - 120000 + 10000); // цена магазина минус награда за достижение «Предприниматель»
  // 30 дней без товара на складе: доход только первые часы, налог капает всё время
  settle({ id: 'shop1', t: 'shop' }, Date.now() + 30 * DAY);
  // следующее действие владельца: сервер видит долг выше потолка — конфискация с выплатой 60%
  const before = acc.profile.bank;
  cityMsg(p, { b: 'biz', a: 'take' , id: 'shop1' });
  list = sent.filter((m) => m.a === 'biz').at(-1);
  const shop = list.list.find((b) => b.id === 'shop1');
  assert.equal(shop.o, null, 'бизнес снова продаётся');
  assert.equal(list.err?.includes('конфисковали'), true, `ошибка про конфискацию: ${list.err}`);
  assert.ok(acc.profile.bank >= before + 72000, `выплата 60% цены: банк ${acc.profile.bank}`);
  assert.ok(sent.some((m) => m.a === 'tax' && m.text?.includes('конфисковало')), 'игроку пришло сообщение о конфискации');
  void origSend; void p.msgs;
});
