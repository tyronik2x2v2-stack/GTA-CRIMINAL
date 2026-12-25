// Общий мир сервера: время и погода одни для всех игроков онлайн.
// Время считается от эпохи (1 реальная секунда = 1 игровая минута), погода детерминированная
// по 11-минутному слоту — сервер и любой клиент сойдутся точно, проверяем чистую логику.
import test from 'node:test';
import assert from 'node:assert/strict';

const { worldMinutes, weatherAt, worldAt, SLOT_SEC } = await import('../../server/world.js');

const T0 = Date.UTC(2026, 5, 15, 12, 0, 0); // лето, полдень UTC

test('время: 1 реальная секунда = 1 игровая минута, день круглый', () => {
  assert.equal(worldMinutes(T0 + 60_000), (worldMinutes(T0) + 60) % 1440);
  assert.equal(worldMinutes(T0 + 1000), (worldMinutes(T0) + 1) % 1440);
  const m = worldMinutes(T0);
  assert.ok(m >= 0 && m < 1440);
  assert.equal(worldMinutes(T0 + 1440_000), m, 'через полные сутки те же минуты');
});

test('погода: внутри слота одна и та же, между запусками не меняется', () => {
  const slotStart = Math.floor(T0 / 1000 / SLOT_SEC) * SLOT_SEC * 1000;
  assert.equal(weatherAt(slotStart), weatherAt(slotStart + 60_000));
  assert.equal(weatherAt(T0), weatherAt(T0 + 5000));
  assert.equal(typeof weatherAt(T0), 'string');
});

test('погода: за 200 слотов встречаются и солнце, и дождь', () => {
  const names = new Set();
  for (let i = 0; i < 200; i++) names.add(weatherAt(T0 + i * SLOT_SEC * 1000));
  assert.ok([...names].some((n) => n.includes('SUNNY') || n.includes('EXTRASUNNY')), 'солнце бывает: ' + [...names].join(','));
  assert.ok([...names].some((n) => n.startsWith('RAINY')), 'дождь тоже бывает: ' + [...names].join(','));
  assert.ok(names.size >= 5, 'погода разнообразная: ' + [...names].join(','));
});

test('зимой песчаной бури нет — вместо неё снег', () => {
  const winter = Date.UTC(2026, 0, 15, 12, 0, 0); // январь
  for (let i = 0; i < 400; i++) assert.notEqual(weatherAt(winter + i * SLOT_SEC * 1000), 'SANDSTORM_DESERT');
  const summer = Date.UTC(2026, 6, 15, 12, 0, 0); // июль
  let sand = false;
  for (let i = 0; i < 400; i++) if (weatherAt(summer + i * SLOT_SEC * 1000) === 'SANDSTORM_DESERT') sand = true;
  assert.ok(sand, 'летом песчаная буря изредка бывает');
});

test('worldAt: одним пакетом время и погода, как уходит игрокам', () => {
  const w = worldAt(T0);
  assert.equal(w.mins, worldMinutes(T0));
  assert.equal(w.w, weatherAt(T0));
});
