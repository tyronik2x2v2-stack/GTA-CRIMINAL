// Дорога и погода: сцепление падает в дождь, по снегу и на гололёде, тормозной путь растёт,
// на скользкой дороге машину заносит. Проверяется чистая логика roadgrip.js — без браузера.
import test from 'node:test';
import assert from 'node:assert/strict';

const noop = () => {};
globalThis.window ??= globalThis; globalThis.addEventListener ??= noop;
globalThis.localStorage ??= { getItem: () => null, setItem: noop, removeItem: noop };
globalThis.document ??= { createElement: () => ({ style: {}, classList: { add: noop, remove: noop, toggle: noop, contains: () => false } }), getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: noop, body: {}, documentElement: {}, hidden: false };

const { G } = await import('../../www/js/state.js');
const R = await import('../../www/js/roadgrip.js');
const { road, roadGrip, roadWet, roadKind, roadWeather, updateRoad, roadNews, brakeStretch } = R;

// прогоняем дорогу вперёд крупными шагами: так же, как это делает игра раз в кадр
const soak = (sec) => { for (let i = 0; i < sec; i++) updateRoad(1); };

test('сухой асфальт: сцепление полное, тормозной путь обычный', () => {
  G.interior = false; G.time = 720; G.settings = G.settings || {}; G.settings.winter = false;
  roadWeather(0, 0, 0); soak(400);
  assert.equal(roadKind(), 'dry');
  assert.equal(road.name, '');
  assert.ok(roadGrip() > 0.98, 'на сухом асфальте сцепление почти единица');
  assert.ok(Math.abs(brakeStretch() - 1) < 0.02, 'тормозной путь обычный');
});

test('в дождь дорога мокреет, сцепление падает, тормозной путь длиннее', () => {
  G.interior = false; G.time = 720; G.settings.winter = false;
  roadWeather(1, 0, 0); soak(200);
  assert.equal(roadKind(), 'wet');
  assert.equal(road.name, 'Мокрая дорога');
  const g = roadGrip();
  assert.ok(g < 0.75 && g > 0.5, `мокрый асфальт держит заметно хуже сухого (${g.toFixed(2)})`);
  assert.ok(roadWet() > 0.8, 'дорога мокрая');
  assert.ok(brakeStretch() > 1.3, `тормозной путь длиннее (${brakeStretch().toFixed(2)})`);
});

test('ливень скользче обычного дождя', () => {
  G.interior = false; G.time = 720; G.settings.winter = false;
  roadWeather(1, 0, 0); soak(200); const обычный = roadGrip();
  roadWeather(1, 0, 1); soak(200); const ливень = roadGrip();
  assert.ok(ливень < обычный, `ливень (${ливень.toFixed(2)}) скользче дождя (${обычный.toFixed(2)})`);
});

test('по снегу скользче, чем под обычным дождём, а ливень не мягче снега', () => {
  G.interior = false; G.time = 720; G.settings.winter = false;
  roadWeather(0, 0, 0); soak(900);
  roadWeather(1, 0, 0); soak(200); const дождь = roadGrip();
  roadWeather(0, 0, 0); soak(900);
  roadWeather(0, 1, 0); soak(300); const снег = roadGrip();
  assert.equal(roadKind(), 'snow');
  assert.equal(road.name, 'Снег на дороге');
  assert.ok(снег < дождь, `снег (${снег.toFixed(2)}) скользче обычного дождя (${дождь.toFixed(2)})`);
  // ливень с лужами — такая же склизкая дорога, как снег, и точно не суше его
  roadWeather(0, 0, 0); soak(900);
  roadWeather(1, 0, 1); soak(200); const ливень = roadGrip();
  assert.ok(ливень <= снег + 0.05, `ливень (${ливень.toFixed(2)}) не суше снега (${снег.toFixed(2)})`);
});

test('зимой ночью после осадков — гололёд, это самое скользкое', () => {
  G.interior = false; G.settings.winter = true; G.time = 120; // два часа ночи
  roadWeather(0.4, 0.4, 0); soak(400);
  assert.equal(roadKind(), 'ice');
  assert.equal(road.name, 'Гололёд');
  const лёд = roadGrip();
  assert.ok(лёд <= 0.35, `на льду сцепление почти на нуле (${лёд.toFixed(2)})`);
  assert.ok(brakeStretch() > 1.5, `тормозной путь в полтора раза длиннее (${brakeStretch().toFixed(2)})`);
  // днём тот же снег гололёдом уже не считается
  G.time = 720; soak(400);
  assert.notEqual(roadKind(), 'ice');
});

test('в помещении дорога не мокнет, а высохнув — возвращается к норме', () => {
  G.settings.winter = false; G.time = 720; G.interior = false;
  roadWeather(1, 0, 0); soak(200);
  assert.ok(roadGrip() < 0.8);
  G.interior = true; soak(600);
  assert.ok(roadGrip() > 0.98, 'в помещении дорога сухая');
  G.interior = false; roadWeather(0, 0, 0); soak(900);
  assert.ok(roadGrip() > 0.98, 'после дождя асфальт высох');
  assert.equal(roadKind(), 'dry');
});

test('дорога намокает быстро, а сохнет долго', () => {
  G.settings.winter = false; G.time = 720; G.interior = false;
  roadWeather(0, 0, 0); soak(600);
  roadWeather(1, 0, 0); soak(20); const намокло = roadWet();
  assert.ok(намокло > 0.9, `за 20 секунд дождя дорога уже мокрая (${намокло.toFixed(2)})`);
  roadWeather(0, 0, 0); soak(20); const подсохло = roadWet();
  assert.ok(подсохло > 0.8, `через 20 секунд после дождя ещё мокро (${подсохло.toFixed(2)})`);
});

test('игрок получает понятные сообщения о дороге', () => {
  assert.match(roadNews('wet')[0], /мокрая/i);
  assert.match(roadNews('snow')[0], /снег/i);
  assert.match(roadNews('ice')[0], /гололёд/i);
  assert.match(roadNews('dry')[0], /высохл/i);
  assert.equal(roadNews('dry')[1], 'ok');
  assert.equal(roadNews('ice')[1], 'err');
  assert.equal(roadNews('нет такого'), null);
});

test('updateRoad сообщает о смене дороги один раз, а не каждый кадр', () => {
  G.settings.winter = false; G.time = 720; G.interior = false;
  roadWeather(0, 0, 0); soak(600);
  roadWeather(1, 0, 0);
  let смен = 0;
  for (let i = 0; i < 200; i++) if (updateRoad(1)) смен++;
  assert.equal(смен, 1, `о смене дороги сказано один раз (${смен})`);
});
