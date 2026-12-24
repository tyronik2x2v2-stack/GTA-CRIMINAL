// Светофоры и банкоматы: встроенный город и карта GTA SA — сигналы по осям, машины трафика стоят на красном,
// банкоматы на местах. Модули игры тянут браузер, поэтому здесь они грузятся после заглушки DOM (как в fines.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const noop = () => {}, els = new Map();
const el = () => new Proxy(function () {}, { get: (t, k) => (k === 'style' ? { setProperty: noop } : k === 'classList' ? { add: noop, remove: noop, toggle: noop, contains: () => false } : k === 'width' || k === 'height' ? 300 : k === Symbol.toPrimitive ? () => '' : k in t ? t[k] : el()), set: (t, k, v) => { t[k] = v; return true; }, apply: () => el() });
globalThis.window ??= globalThis; globalThis.addEventListener ??= noop; globalThis.localStorage ??= { getItem: () => null, setItem: noop, removeItem: noop };
globalThis.fetch ??= () => Promise.reject(new Error('нет сети')); // игры нет сети — запросы сразу не удаются (без ожидания и таймеров)
globalThis.document ??= { createElement: el, getElementById: (id) => { if (id === 'chat-lines') return null; if (!els.has(id)) els.set(id, el()); return els.get(id); }, querySelector: () => el(), querySelectorAll: () => [], addEventListener: noop, hidden: false, visibilityState: 'visible', body: el(), head: el() };
for (const k of ['setInterval', 'setTimeout']) { const f = globalThis[k]; globalThis[k] = (...a) => { const t = f(...a); t.unref?.(); return t; }; }
// в браузере 'three' берётся из importmap (www/index.html), здесь — тот же файл из www/lib
if (!fs.existsSync(new URL('../../node_modules/three', import.meta.url))) await import('../three-register.mjs');

const { G } = await import('../../www/js/state.js');
const { N, LOT, ROAD, HALF, roadLine } = await import('../../www/js/citygrid.js');
const { Traffic, phaseOf, TIMING, RED_FINE } = await import('../../www/js/traffic.js');
const { AI } = await import('../../www/js/ai.js');
const { newProfile } = await import('../../www/js/storage.js');
const { invalidateVehicleGrid, nearbyVehicles } = await import('../../www/js/entities.js');
const THREE = await import('../../www/lib/three.module.min.js');

const CAR_LEN = 4.4, SP = 8, JR = ROAD / 2 + 1.6, LINE = JR + CAR_LEN * 0.55 + 0.3; // стоп-линия: центр перекрёстка + это; за ней машина уже «на перекрёстке»
// машина, вставшая у стоп-линии, стоит с небольшим запасом перед ней: d — сколько её центру осталось до центра перекрёстка
const stopLine = (d, what, R = JR) => { const L = R + CAR_LEN * 0.55 + 0.3; assert.ok(d > L - 1 && d < L + 1.5, what + ': ' + d.toFixed(2) + ' м от центра, стоп-линия ' + L.toFixed(2) + ' (центр машины — чуть перед ней)'); };
// стоит на красном у самого q (на стоп-линии) и стоит в том же месте, сколько ни жди; возвращает, сколько её центру осталось до центра q
const waits = (S, v, axis, what = '') => { const d = axis === 'x' ? S.q.x - v.x : S.q.z - v.z; stopLine(d, 'у стоп-линии' + what); assert.ok(v.speed < 0.3 && S.ai.atRed(v), 'стоит' + what + ' и игра это знает: ' + v.speed.toFixed(2)); return d; };
// машина без светофора на её пути стоит не ближе, чем ей нужно, до центра перекрёстка: стоп-линии там нет
const noStopLine = (d, R, what) => assert.ok(d > R - 1, what + ': ' + d.toFixed(2) + ' м от центра перекрёстка');
// сетка, по которой игра ищет машины рядом (entities.js): состав изменился — её строят заново, когда её спросят
const regrid = () => { invalidateVehicleGrid(); };

const ok = (x) => x === 'red' || x === 'yellow' || x === 'green';

// мир для проверки машин: игрок далеко, прохожих и других машин нет (кроме тех, что поставит сам тест).
// Где карта GTA SA, дорога прямо по курсу машины (world.steer), а переносят машину на этой карте через world.placeCar.
function setup({ gta = false } = {}) {
  // Мир проверки — как в игре: улица i идёт по X = roadLine(i), улица j — по Z = roadLine(j). В игре перекрёстки, которые знают светофоры
  // (Traffic), и перекрёстки, где сходятся улицы (улицы встроенного города), — это одно и то же, и здесь так же:
  // перекрёсток q стоит в (8, 8), а вокруг него город из настоящих чисел (citygrid.js), но маленький: светофоры и перекрёстки-улицы
  // задаёт проверка сама (street: [...]), чтобы было ясно, что она проверяет.
  G.world = { gta: false, pois: [] };
  const T = new Traffic(), roads = new Map(), signals = new Map();
  let lit = null; // часы «когда» (см. when): пока они заданы, светофоры стоят на них, а не на часах Traffic
  const ai = Object.create(AI.prototype); ai.traffic = []; ai.honk = () => {};
  const q = { x: roadLine(8), z: roadLine(8), r: JR, city: true, i: 8, j: 8, o: 0 }; // сдвиг фаз 0: начинает с зелёного вдоль X
  G.paused = false; // Traffic запоминает G.paused при создании
  G.profile = Object.assign(newProfile('Ivan_Petrov', 'm', 0, 20), { level: 4, cash: 300 });
  G.player = { x: 9999, y: 0, z: 9999, vehicle: null }; G.remotes = new Map(); G.peds = []; G.vehicles = [];
  G.online = false; G.mp = false; G.interior = null; G.settings = { drawDistance: 200 };
  G.police = null; G.fun = null;
  // сетка машин в игре не больше одной машины: здесь её нет вовсе, вокруг() просматривает весь список — и упрощённые машины на месте сразу
  G.nearbyVehicles = (x, z, r) => G.vehicles.filter((o) => Math.hypot(o.x - x, o.z - z) < r);
  const moved = [], placed = [], near = new Map(), caps = new Map();
  // карту GTA SA ведёт по дорожному графу world.steer; где улицы встроенного города (roadAt), там нет вовсе (street())
  if (gta) { G.world.gta = true; G.world.steer = (v) => ({ x: v.x + Math.sin(v.ry) * 500, z: v.z + Math.cos(v.ry) * 500 }); }
  G.world.placeCar = (v) => { moved.push(v); v.x = 9999; v.z = 9999; v.speed = 0; };
  // переносит машину та же функция, что в игре (AI.placeCar), только «другая улица» здесь — место в стороне
  ai.placeCar = (v, anywhere, what) => { AI.prototype.placeCar.call(ai, v, true, what); placed.push([v, what]); v.x = 9999; v.z = 9999; v.speed = 0; };
  // «светофоры стоят на моменте t» — как set(t), но когда не останавливая T.t: для when
  const pin = (t) => { lit = t; T.t = t; G.paused = true; };
  // перекрёсток (i, j) со светофором (несколько — street(a, b, …), каждый: номер, сдвиг фаз, радиус). Запись (8, 8) — это q, а остальные
  // идут по городу настоящими числами: улица i через X = roadLine(i), улица j через Z = roadLine(j), радиус перекрёстка — как в игре.
  // street() — светофоров нет вовсе
  const street = (...list) => {
    roads.clear(); signals.clear(); T.junc = new Map();
    for (const [i, j, o = 0, r = JR] of list) {
      const p = i === 8 && j === 8 ? q : { x: roadLine(i), z: roadLine(j), r, city: true, i, j, o };
      if (p === q) q.r = r;
      roads.set(i + ',' + j, p); signals.set(p, [o, null]); T.junc.set(i + ',' + j, p); T.add(p);
    }
  };
  street([8, 8]);
  // улицы: перекрёсток, которого нет в street(), — не улица (улицы здесь задаёт проверка, чтобы было ясно, где какие)
  G.world.roadAt = (x, z) => {
    for (const p of roads.values()) { const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz); if (d <= p.r) return { q: p, dx, dz, d }; }
    return null;
  };
  // где её полоса и свернёт ли она на узле — как в игре (ai.road), но перекрёсток её узла — из street(): у светофора и у улицы один адрес
  ai.road = (v, steerOn = false) => {
    const a = v.ai, di = Math.sign(a.ti - a.fi), dj = Math.sign(a.tj - a.fj), n = a.next, turn = !!n && (n[0] !== di || n[1] !== dj) && !a.rolled;
    const p = roads.get(a.ti + ',' + a.tj);
    if (!p) return { di, dj, turn, tx: roadLine(a.ti) - dj * 4.2, tz: roadLine(a.tj) + di * 4.2 + (steerOn && turn ? (n[1] || 0) * 3.2 : 0) };
    return { di, dj, turn, tx: p.x - dj * 4.2 + (steerOn && turn ? (n[0] || 0) * 3.2 : 0), tz: p.z + di * 4.2 + (steerOn && turn ? (n[1] || 0) * 3.2 : 0) };
  };
  // сигнал на перекрёстке p для того, кто едет в направлении (ux, uz): 'red' | 'yellow' | 'green' | 'off' (мигает) | null (светофора нет).
  // Вдоль X — ось 0, вдоль Z — ось 1. Можно подменить, что видно: setSignal(p, ось, что) или setSignal(p, null) — как обычно.
  // (В игре сигнал даёт сам Traffic.signal по своей оси — это проверяют случаи «перекрёстки на месте» и «перекрёсток-объект»)
  const signalOf = (p, ux, uz) => {
    const s = signals.get(p);
    if (!s || Math.abs(ux) + Math.abs(uz) < 1e-3) return null;
    const k = Math.abs(ux) >= Math.abs(uz) ? 0 : 1, o = s[1];
    if (o && o[k]) return o[k];
    const z = T.zap, t = lit ?? T.t, qq = p === q ? Object.assign(p, { o: s[0] }) : p;
    if (z && t < z.until && Math.hypot(qq.x - z.x, qq.z - z.z) < qq.r + 6) return Math.floor(t * 1.25) % 2 ? 'yellow' : 'off';
    return phaseOf(qq, k, t);
  };
  T.signal = signalOf;
  const setSignal = (p, k, what) => { const s = signals.get(p); if (s) { if (k == null) s[1] = null; else s[1] = Object.assign(s[1] || {}, { [k]: what }); } };
  // светофор перекрёстка p светит s1 вдоль оси k и остаётся таким ещё sec секунд — первый такой момент; часы ставятся на него
  const when = (p, k, s1, sec) => {
    const s = signals.get(p); if (!s) return null;
    const qq = p === q ? Object.assign(p, { o: s[0] }) : p, o = Math.round(qq.o || 0), n = Math.round(sec * 10);
    for (let i = 0; i < 900; i++) { let good = true; for (let j = 0; j <= n && good; j++) good = phaseOf(qq, k, (i + j - o) / 10) === s1; if (good) { lit = null; t0 = (i - o) / 10; T.t = t0; G.paused = true; return t0; } }
    return null;
  };
  let t0 = 0;
  const set = (t) => { lit = null; t0 = t; T.t = t; G.paused = true; return t; }; // пока часы стоят, сигналы не идут и сами (clock)
  // проехать sec секунд: машины думают каждый кадр; time = true — часы светофоров идут, иначе стоят на t0
  let FR = 0; // сколько кадров прогнала последняя run
  const run = (sec, time = false) => {
    G.paused = !time; FR = 0;
    for (let t = 0; t < sec; t += 0.05) {
      if (time) { lit = null; T.t += 0.05; } else { lit = t0; T.t = t0; }
      regrid(); FR++;
      for (const v of [...G.vehicles]) if (v.ai) ai.updateCar(v, 0.05);
    }
    lit = null;
  };
  // Машина проверки: как настоящая (Vehicle.drive), только простая. drive(dt, th, st, br) — газ, руль, тормоз; ускоряется на 3 м/с²,
  // тормозит на 4.5 м/с², в ту, что стоит впереди, не въезжает. Курс она сама не меняет и путь по улицам не выбирает (следующую улицу
  // за неё задаёт проверка в ai.next) — это важно: тогда всё, что она делает у светофора, — работа настоящего ai.js.
  // G.vehicles — настоящий список машин, и проверка, переставляя машину без regrid(), видит, что нашла игра (её сетка машин могла
  // ещё не заметить, что машина уехала)
  const car = (x, z, ry, sp, ai0 = { wait: 0 }) => {
    const v = { x, y: 0, z, ry, speed: sp, spec: { len: CAR_LEN, maxSpeed: 16 }, ai: Object.assign({ wait: 0 }, ai0), driver: null, pursuit: null, group: { visible: true } };
    let br = false;
    v.drive = (dt, th, st, brake) => {
      const n = near.get(v); if (n && Math.hypot(n[0] - v.x, n[1] - v.z) < 1.2 && !br) caps.set(v, n[2]); // (запрет тормозить важнее предела скорости)
      let hard = !!brake; br = false; // тормозить резко — только по команде машины; то, что впереди, — обычное торможение
      if (!hard) for (const o of G.vehicles) {
        if (o === v) continue;
        const rx = o.x - v.x, rz = o.z - v.z, fx = Math.sin(v.ry), fz = Math.cos(v.ry), f = rx * fx + rz * fz;
        if (f > 0 && Math.abs(rx * fz - rz * fx) < 2.2) {
          const gap = f - CAR_LEN, want = Math.sqrt(2 * 3.5 * Math.max(0, gap - 1.2)); // не въехать в ту, что впереди: замедлить так, чтобы встать за ней
          if (gap < 1.2) hard = true; else if (v.speed > want + 0.05) brake = true;
        }
      }
      if (!hard && caps.has(v) && v.speed > caps.get(v) + 0.2) hard = true;
      v.speed = Math.max(0, Math.min(30, v.speed + (th && !hard && !brake ? 3 : 0) * dt - (hard ? 4.5 : brake ? 3.5 : 0) * dt));
      v.x += Math.sin(v.ry) * v.speed * dt; v.z += Math.cos(v.ry) * v.speed * dt;
      v.brake = hard || brake;
    };
    v.sync = () => {};
    G.vehicles.push(v); regrid(); return v;
  };
  // что видит камера (T.botRan): он только зовётся, а считает проверка сама (said)
  const said = []; T.botRan = (qq, vv) => { said.push([qq, vv]); };
  return { T, ai, q, car, when, set, run, placed, moved, street, setSignal, signalOf, pin, said, LINE, JR, ROAD, FR: () => FR };
}// машина едет вдоль X вправо по правой стороне улицы (Z = PZ); до центра перекрёстка q ей остаётся `back` м. Путь её — от узла (7, 8) к узлу (8, 8)
const east = (S, back, sp = SP) => S.car(S.q.x - back, S.q.z + 4.2, Math.PI / 2, sp, { fi: 7, fj: 8, ti: 8, tj: 8, next: [1, 0], wait: 0 }); // после (8, 8) поедет дальше по той же улице
// то же вдоль Z (курс 0 — в сторону +Z), по правой стороне улицы (X = PX): от узла (8, 7) к узлу (8, 8)
const south = (S, back, sp = SP) => S.car(S.q.x - 4.2, S.q.z - back, 0, sp, { fi: 8, fj: 7, ti: 8, tj: 8, next: [0, 1], wait: 0 });
// сдвиг фаз перекрёстка (i, j) во встроенном городе — как в игре: (i·5 + j·3) mod 12 двенадцатых полуцикла, в десятых секунды (тики)
const oOf = (q) => Math.round(((((q.i * 5 + q.j * 3) % 12) + 12) % 12) * (TIMING.cycle / 2 / 12) * 10);
// светофор перекрёстка p вдоль оси k светит s1 ещё sec секунд подряд — часы ставятся на этот момент
const at = (S, p, k, s1, sec) => { const t = S.when(p, k, s1, sec); assert.notEqual(t, null, 'нашлось, когда вдоль оси ' + k + ' ' + s1 + ' ' + sec + ' с'); return S.set(t); };

// ---------- сигналы ----------
test('фазы светофора: две оси по очереди, никогда не зелёные обе сразу, жёлтый перед красным', () => {
  const q = { o: 4.3 }, n = 0.25, seen = new Set();
  for (let t = 0; t < TIMING.cycle * 3; t += n) {
    const a = phaseOf(q, 0, t), b = phaseOf(q, 1, t);
    assert.ok(ok(a) && ok(b));
    assert.ok(!(a === 'green' && b === 'green'), 'обеим осям зелёный сразу: t=' + t);
    assert.ok(!(a === 'yellow' && b === 'yellow'), 'обеим осям жёлтый сразу: t=' + t);
    seen.add(a);
  }
  assert.deepEqual([...seen].sort(), ['green', 'red', 'yellow']);
  // длины фаз: зелёный 12 с, жёлтый 3 с, красный 17 с; за цикл 32 с ось видит всё ровно по разу
  const count = (dir) => { const c = { green: 0, yellow: 0, red: 0 }; for (let t = 0; t < TIMING.cycle; t += n) c[phaseOf(q, dir, t)] += n; return c; };
  for (const dir of [0, 1]) { const c = count(dir); assert.ok(Math.abs(c.green - 12) < 0.3 && Math.abs(c.yellow - 3) < 0.3 && Math.abs(c.red - 17) < 0.3, 'длины фаз оси ' + dir + ': ' + JSON.stringify(c)); } // красный — пока у поперечной оси зелёный и жёлтый, и ещё секунда «все красные»
});

test('встроенный город: перекрёстки на месте, сигнал зависит от оси и от того, у какого перекрёстка стоишь', () => {
  // здесь город настоящий, целиком (из тех же чисел, что строит world.js). Город сеткой (citygrid.js): улица i идёт по X = roadLine(i),
  // улица j — по Z = roadLine(j). Светофоры ставит сама игра (Traffic.init): по одному на каждый перекрёсток
  G.world = { gta: false, pois: [] }; const T = new Traffic(); T.init(); G.paused = false;
  let n = 0; const inCity = (x, z) => Math.abs(x) <= HALF && Math.abs(z) <= HALF;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const q = T.junction(i, j);
    if (!inCity(roadLine(i), roadLine(j))) { assert.equal(q, null, 'улица ' + i + ',' + j + ' за краем города — перекрёстка нет'); continue; }
    assert.ok(q, 'перекрёсток ' + i + ',' + j); assert.deepEqual([q.x, q.z, q.r], [roadLine(i), roadLine(j), ROAD / 2 + 1.6]); assert.equal(q.city, true); n++;
  }
  assert.ok(n > 0 && T.junc.size === n, 'перекрёстков столько, сколько сходятся улиц: ' + n);
  assert.equal(T.junction(-1, 0), null); assert.equal(T.junction(N + 1, 0), null, 'за последней улицей — нет'); assert.equal(T.junction(99, 3), null);
  // сдвиг фаз перекрёстка — по номерам улиц, и он меньше полуцикла (иначе вдоль улицы было бы два перекрёстка с одной фазой)
  let last = -1;
  for (let i = 0; i <= N; i++) {
    const q = T.junction(i, 8);
    assert.equal(q.o, oOf(q), 'сдвиг фаз перекррёстка (' + i + ', 8) задаётся номерами улиц: ' + q.o);
    assert.ok(q.o >= 0 && q.o * 2 < TIMING.cycle * 10, 'и он в пределах полуцикла: ' + q.o);
    if (i) assert.notEqual(q.o, last, 'у соседнего перекрёстка вдоль улицы сдвиг другой');
    last = q.o;
  }
  // кто подъезжает к перекрёстку — находит его: ближайший к точке, не дальше R; а где перекрёстка нет, там и нет
  const q = T.junction(8, 8), Q = (dx, dz) => [q.x + dx, q.z + dz];
  assert.equal(T.nearest(...Q(3, 5), 30).q, q); assert.ok(Math.abs(T.nearest(...Q(3, 5), 30).d - Math.hypot(3, 5)) < 1e-9);
  assert.equal(T.nearest(...Q(30, 0), 30), null, 'дальше R — не наш');
  assert.equal(T.nearest(...Q(1e5, 1e5), 30), null, 'посреди квартала, далеко от перекрёстков, — нет');
  // сигнал зависит от оси: вдоль X — один, вдоль Z — другой; и от того, у какого перекрёстка стоишь
  const seen = new Set();
  for (let t = 0; t < 64; t += 0.7) {
    T.t = t; const a = T.lit(q, 0), b = T.lit(q, 1);
    assert.equal(T.signal(q, 1, 0), a); assert.equal(T.signal(q, -1, 0.1), a, 'направление назад по той же улице — та же ось');
    assert.equal(T.signal(q, 0.1, 1), b); assert.equal(T.signal(q, 0, -1), b);
    assert.ok(ok(a) && ok(b) && !(a === 'green' && b === 'green'), 'никогда обеим осям зелёный сразу: t=' + t);
    seen.add(a + '/' + b);
  }
  assert.ok(seen.size >= 5, 'за 64 секунды видели разные пары сигналов: ' + [...seen].join(' '));
  assert.equal(T.signal(q, 0, 0), null, 'куда едет — неизвестно'); assert.equal(T.signal(null, 1, 0), null, 'перекрёстка нет');
  // столбы и водители спрашивают у мира, а он — у светофоров: те же ответы
  T.t = 7.3;
  assert.equal(G.world.tlSignal(0, 8, 8), T.lit(q, 0)); assert.equal(G.world.tlSignal(1, 8, 8), T.lit(q, 1), 'столб спрашивает по номерам улиц и оси');
  assert.equal(G.world.tlSignal(0, 40, 40), 'red', 'столб там, где перекррёстка нет, — красный');
  assert.equal(G.world.signalFor(1, 0, ...Q(4, 1)), T.lit(q, 0), 'водитель спрашивает по точке и направлению'); assert.equal(G.world.signalFor(0, 1, ...Q(4, 1)), T.lit(q, 1));
  assert.equal(G.world.signalFor(0, 1, ...Q(-2, 3)), T.lit(q, 1), 'с любой стороны'); assert.ok(ok(G.world.signalFor(1, 0, ...Q(2, -q.r - 40)) ?? 'red'), 'далеко от перекрёстка — сигнал ближайшего светофора, а где его нет — красный');
  // соседние перекрёстки в один и тот же момент светят в разные стороны (фазы сдвинуты): где-то зелёный вдоль X, а где-то вдоль Z
  let differ = 0;
  for (let t = 0; t < 32; t += 0.5) {
    T.t = t; const a = T.lit(T.junction(7, 8), 0), b = T.lit(T.junction(9, 8), 0), c = T.lit(q, 0);
    if (a !== b || a !== c || b !== c) differ++;
  }
  assert.ok(differ > 20, 'у соседних перекрёстков свои фазы: в ' + differ + ' из 64 моментов вдоль X они светят не одинаково');
  assert.notEqual(T.junction(7, 8).o, q.o); assert.notEqual(T.junction(9, 8).o, q.o);
});

test('карта GTA SA: перекрёсток-объект отвечает сигналом своей оси, мигает жёлтым после наезда', () => {
  G.world = { gta: true, pois: [] }; G.player = { x: 104, y: 12, z: 205, vehicle: null }; G.gp = null; G.settings = { drawDistance: 200 }; const T = new Traffic();
  const q = { x: 100, y: 12, z: 200, r: 8, gta: true, o: 0 }; T.add(q); const far = { x: 5000, y: 3, z: 5000, r: 8 }; T.add(far);
  G.paused = false; T.update(1); // часы — обычное число (идут сами, см. ниже)
  // водитель находит ближайший перекррёсток
  assert.equal(T.nearest(104, 205, 14).q, q); assert.equal(T.nearest(104, 205).d, Math.hypot(4, 5));
  assert.equal(T.nearest(130, 205, 14), null, 'дальше R — не наш'); assert.equal(T.nearest(130, 205, 30), null, 'дальше 30 м — не наш');
  // сигнал — по оси, в которую едут
  const pairs = new Set();
  for (let t = 0; t < 64; t += 0.7) {
    T.t = t; const a = T.lit(q, 0), b = T.lit(q, 1);
    assert.equal(T.signal(q, 1, 0.05), a); assert.equal(T.signal(q, -1, 0.2), a); assert.equal(T.signal(q, 0.05, 1), b); assert.equal(T.signal(q, 0.3, -1), b);
    assert.ok(ok(a) && ok(b) && !(a === 'green' && b === 'green')); pairs.add(a + '/' + b);
  }
  assert.ok(pairs.size >= 5);
  assert.equal(T.signal(q, 0, 0), null, 'куда едет — неизвестно'); assert.equal(T.signal(null, 1, 0), null); assert.equal(T.signal(undefined, 1, 0), null);
  assert.equal(G.world.signalFor, undefined, 'на карте GTA SA сигнал спрашивают у перекрёстка, а не у мира');
  assert.equal(G.world.tlSignal, undefined);
  // у другого перекрёстка свои часы (свой сдвиг фаз): они не светят в ногу
  let differ = 0; for (let t = 0; t < 32; t += 0.5) { T.t = t; if (T.lit(q, 0) !== T.lit(far, 0)) differ++; }
  assert.ok(differ > 10, 'два перекрёстка из двух — с разными сдвигами фаз: в ' + differ + ' из 64 моментов вдоль X они светят не одинаково');
  // часы идут, пока игра не на паузе и игрок жив и на свободе
  T.t = 5; G.paused = true; T.update(0.5); assert.equal(T.t, 5, 'на паузе часы стоят'); assert.equal(typeof T.t, 'number');
  G.paused = false; T.update(0.5); assert.equal(T.t, 5.5, 'без паузы идут');
  G.gp = { dead: true }; T.update(0.5); assert.equal(T.t, 5.5, 'пока игрок погиб — стоят'); G.gp = { arrested: true }; T.update(0.5); assert.equal(T.t, 5.5, 'пока арестован — стоят'); delete G.gp; T.update(0.5); assert.equal(T.t, 6);
  // после наезда на человека светофор мигает жёлтым, потом снова обычный цикл
  T.zap = { x: 100, z: 200, until: 9 }; const s = new Set(), s2 = new Set(); for (let t = 1; t < 9; t += 0.2) { T.t = t; s.add(T.lit(q, 0)); s2.add(T.signal(q, 1, 0)); }
  assert.deepEqual([...s].sort(), ['off', 'yellow'], 'мигает'); assert.deepEqual([...s2].sort(), ['off', 'yellow'], 'и водитель видит то же самое');
  T.t = 20; assert.ok(ok(T.lit(q, 0)) && T.lit(q, 0) !== 'off'); assert.ok(ok(T.signal(q, 0, 1)));
  // мигает только тот перекрёсток, где был наезд
  const near2 = { x: 140, y: 12, z: 200, r: 8, gta: true, o: 0 }; T.add(near2); T.zap = { x: 100, z: 200, until: 30 }; const s3 = new Set();
  for (let t = 1; t < 29; t += 0.2) { T.t = t; s3.add(T.lit(near2, 0)); }
  assert.ok(!s3.has('off'), 'соседний перекрёсток не мигает'); T.zap = null;
  assert.ok(RED_FINE.min >= 50 && RED_FINE.max > RED_FINE.min, 'штраф за красный — от ' + RED_FINE.min + ' до ' + RED_FINE.max);
});

test('фазы: смена только по кругу зелёный → жёлтый → красный → зелёный, ни одного сказка через фазу', () => {
  for (const o of [0, 3.1, 9.667, 28.9]) {
    const q = { o }; let prev = phaseOf(q, 0, 0);
    for (let t = 0.01; t < TIMING.cycle * 4; t += 0.01) {
      const a = phaseOf(q, 0, t);
      if (a !== prev) { assert.equal(prev + '>' + a, { 'green>yellow': 1, 'yellow>red': 1, 'red>green': 1 }[prev + '>' + a] ? prev + '>' + a : 'скачок ' + prev + '>' + a); prev = a; }
    }
  }
});

// ---------- машины трафика ----------
test('встроенный город: на красном встаёт у стоп-линии и стоит, на зелёном проезжает', () => {
  const S = setup(), { q } = S;
  at(S, q, 0, 'red', 12);
  const v = east(S, 24);
  S.run(4);
  waits(S, v, 'x'); assert.equal(v.brake, true, 'и стоит на тормозе');
  S.run(6);
  stopLine(q.x - v.x, 'там же, пока красный'); assert.ok(v.speed < 0.3 && S.ai.atRed(v), 'стоит там же, пока красный: ' + (q.x - v.x).toFixed(2)); assert.deepEqual([v.ai.ti, v.ai.tj], [8, 8], 'и не свернула с улицы, стоя на красном: её путь — по-прежнему к узлу (8, 8)');
  assert.equal(S.moved.length, 0, 'стоящую на красном машину не переносят'); assert.equal(S.said.length, 0, 'камера её не штрафует: она стоит, а не проезжает');
  at(S, q, 0, 'green', 9); S.run(6, true);
  assert.ok(v.x > q.x + q.r + 1, 'на зелёном проехал перекрёсток: ' + (v.x - q.x).toFixed(1));
  assert.ok(!S.ai.atRed(v));
});

test('встроенный город: в очереди у красного стоят все, кто подъехал, на зелёном едут все', () => {
  const S = setup(), { q } = S;
  at(S, q, 0, 'red', 8);
  // первая уже стоит у стоп-линии, вторая и третья подъезжают следом и встают за ней
  const a = east(S, LINE + 0.5, 0), b = east(S, 26), c = east(S, 40);
  S.run(8);
  assert.ok([a, b, c].every((v) => v.speed < 0.3), 'все трое стоят: ' + [a, b, c].map((v) => v.speed.toFixed(2)));
  assert.ok([a, b, c].every((v) => S.ai.atRed(v)), 'игра знает, что ждут красного все трое');
  assert.ok(q.x - a.x > LINE - 1 && q.x - a.x < LINE + 1.5, 'первый — у стоп-линии: ' + (q.x - a.x).toFixed(2));
  const d1 = a.x - b.x, d2 = b.x - c.x;
  assert.ok(d1 > CAR_LEN + 0.8 && d1 < CAR_LEN + 3, 'второй — за первым с промежутком: между центрами ' + d1.toFixed(2));
  assert.ok(d2 > CAR_LEN + 0.8 && d2 < CAR_LEN + 3, 'третий — за вторым: между центрами ' + d2.toFixed(2));
  assert.equal(S.moved.length, 0, 'очередь не считается затором: никого не переносят');
  assert.ok(S.FR() <= 161, 'часы всё это время стоят на красном (8 секунд — меньше, чем он горит в жизни): ' + S.FR());
  // зелёный: трогаются по очереди — первый раньше второго, второй раньше третьего — и все проезжают
  at(S, q, 0, 'green', 9); let order = null;
  for (let t = 0; t < 12; t += 0.05) { S.run(0.05, true); if (!order) { const go = [a, b, c].map((v) => v.speed > 0.3); if (go[0] && !go[2]) order = go.map((x) => (x ? 1 : 0)).join(''); } }
  assert.ok(order === '100' || order === '110', 'на зелёном первым трогается тот, кто стоит первым: ' + order);
  assert.ok([a, b, c].every((v) => v.x > q.x + q.r), 'на зелёном проехали все: ' + [a, b, c].map((v) => (v.x - q.x).toFixed(1)));
  assert.ok([a, b, c].every((v) => !S.ai.atRed(v)));
  assert.equal(S.moved.length, 0);
});

test('встроенный город: встречная улица на красном, пока моей зелёный; и наоборот', () => {
  const S = setup(), { q } = S;
  // момент, когда вдоль X зелёный, а вдоль Z красный и останется красным
  const t = S.setSignal(q, 0, 'green') || 0; S.setSignal(q, 1, 'red'); S.set(t);
  const z = south(S, 30), x = east(S, 24);
  S.run(5); // хватит, чтобы доехать и встать
  waits(S, z, 'z'); assert.equal(S.ai.atRed(x), false);
  assert.ok(x.x > q.x + q.r && x.speed > 3, 'едущая вдоль X на зелёном проехала мимо: ' + (x.x - q.x).toFixed(1));
  assert.equal(S.moved.length, 0); assert.equal(S.said.length, 0);
  // и наоборот: вдоль Z зелёный, вдоль X красный — теперь едет она, а эта ждёт
  const S2 = setup(), w = south(S2, 26), y = east(S2, 26); S2.setSignal(S2.q, 0, 'red'); S2.setSignal(S2.q, 1, 'green');
  S2.run(5);
  assert.ok(w.z > S2.q.z + S2.q.r && w.speed > 3, 'вдоль Z на зелёном проехала: ' + (w.z - S2.q.z).toFixed(1));
  assert.ok(y.speed < 0.3 && S2.q.x - y.x > S2.LINE - 1 && S2.ai.atRed(y), 'вдоль X на красном ждёт: ' + (S2.q.x - y.x).toFixed(2) + ', скорость ' + y.speed.toFixed(3));
  // и это не «подменённый» сигнал, а настоящие фазы: в обычной жизни вдоль одной оси зелёный как раз тогда, когда вдоль другой красный
  const S3 = setup(); let same = 0, diff = 0;
  for (let t3 = 0; t3 < 32; t3 += 0.5) { S3.set(t3); const a = S3.signalOf(S3.q, 1, 0), b = S3.signalOf(S3.q, 0, 1); if (a === b) same++; else diff++; }
  assert.ok(diff > 20, 'вдоль двух осей одновременно светит разное: в ' + diff + ' из 64 моментов из 32 секунд'); assert.ok(same < 10);
});

test('встроенный город: на жёлтом не успевает затормозить — доезжает; далеко на жёлтом — встаёт', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  // вплотную и быстро: на 10 м/с тормозной путь 13 м, а до стоп-линии меньше метра: на жёлтом уже не затормозить.
  // Жёлтый горит (часы стоят), машина уже у самой линии
  const S = setup(), { q } = S; S.setSignal(q, 0, 'yellow');
  const v = S.car(q.x - LINE + 0.1, q.z + 4.2, Math.PI / 2, 10, { fi: 7, fj: 8, ti: 8, tj: 8, next: [1, 0], wait: 0 }); S.run(0.1);
  assert.equal(!!v.ai.go, true, 'на жёлтом вплотную и быстро — едет'); assert.ok(v.speed > 9.9 && !v.brake, 'и не тормозит: ' + v.speed.toFixed(1)); const x0 = v.x; S.run(1.2);
  assert.ok(v.x > x0 + 10 && v.x > q.x + q.r, 'не затормозил посреди дороги, а проехал: ' + (v.x - q.x).toFixed(1));
  // на полном ходу в паре метров от линии — тоже доезжает: встать на месте она не может
  const S4 = setup(); S4.setSignal(S4.q, 0, 'yellow');
  const f = east(S4, LINE - 2, 10); S4.run(0.1);
  assert.equal(!!f.ai.go, true, 'на полном ходу в двух метрах от линии — едет'); assert.ok(f.speed > 9.9 && !f.brake);
  // и когда жёлтый загорелся перед самой линией: ехала на зелёном, в метре от линии загорелся жёлтый — не тормозит рывком
  const S5 = setup(); const g = east(S5, LINE - 1.2, 10); S5.setSignal(S5.q, 0, 'green'); S5.run(0.1);
  assert.ok(!g.ai.go && g.speed > 9.9, 'на зелёном едет'); S5.setSignal(S5.q, 0, 'yellow'); S5.run(0.1);
  assert.equal(!!g.ai.go, true, 'жёлтый в метре от линии — доезжает'); assert.ok(!g.brake && g.speed > 9.9);
  // издалека на жёлтом: тормозит заранее и встаёт у линии
  const S2 = setup(), w = east(S2, 30); S2.setSignal(S2.q, 0, 'yellow'); S2.run(3);
  assert.ok(w.speed < 0.5, 'издалека на жёлтом встал: скорость ' + w.speed.toFixed(2));
  stopLine(S2.q.x - w.x, 'у стоп-линии'); assert.ok(S2.ai.atRed(w), 'игра знает, что ждёт');
  assert.equal(!!w.ai.go, false); assert.equal(S2.moved.length, 0, 'стоящую на жёлтом не переносят');
  // уже ждала на красном — жёлтый ей не разрешение: стоит, пока не загорится зелёный
  const S3 = setup(), u = east(S3, 26); S3.setSignal(S3.q, 0, 'red'); S3.run(5);
  waits(S3, u, 'x');
  S3.setSignal(S3.q, 0, 'yellow'); S3.run(2);
  assert.ok(u.speed < 0.3 && S3.ai.atRed(u), 'по жёлтому не трогается и не разгоняется: ' + u.speed.toFixed(2) + ', ' + (S3.q.x - u.x).toFixed(2));
  S3.setSignal(S3.q, 0, 'green'); S3.run(3);
  assert.ok(u.speed > 2 || u.x > S3.q.x, 'а на зелёном поехала: скорость ' + u.speed.toFixed(2));
  assert.equal(S3.moved.length, 0); assert.equal(S3.said.length, 0);
});

test('встроенный город: кто ждал на красном, по жёлтому не трогается', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  const S = setup(), { q } = S;
  at(S, q, 0, 'red', 3);
  const v = east(S, 24); S.run(4.5);
  const d = waits(S, v, 'x'); assert.equal(S.signalOf(q, 1, 0), 'red', 'часы в этот момент стоят на красном');
  // на жёлтый её путь тоже закрыт: стоит там же и на тормозе (хотя на красном стояла уже долго и ей и не терпится поехать)
  let t = null; for (let k = 0; k < 90 && t == null; k += 0.1) if (S.signalOf(q, 1, 0) === 'yellow' && S.signalOf(q, 1, 0, k + 2) === 'yellow') t = k;
  assert.notEqual(t, null); S.set(t); S.run(2);
  assert.ok(v.speed < 0.3 && v.brake, 'по жёлтому стоит на тормозе: скорость ' + v.speed.toFixed(2));
  assert.ok(Math.abs(q.x - v.x - d) < 0.05, 'там же, где стояла на красном: ' + (q.x - v.x).toFixed(2));
  assert.ok(!v.ai.go && S.ai.atRed(v), 'игра знает, что она всё ещё ждёт');
  // сосед, который подъехал на жёлтом издалека (40 м за 2 секунды не проехать), встаёт за ней, а не обгоняет
  const w = east(S, 40, 4); S.run(2);
  assert.ok(w.speed < 0.3 && v.x - w.x > CAR_LEN && v.x - w.x < CAR_LEN + 9, 'второй встал за ней, в нескольких метрах позади: между центрами ' + (v.x - w.x).toFixed(2));
  assert.ok(!w.ai.go && S.ai.atRed(w));
  at(S, q, 0, 'green', 8); S.run(3, true);
  assert.ok(v.x > q.x && w.x > v.x, 'на зелёном поехали по очереди: ' + [v, w].map((o) => (o.x - q.x).toFixed(1)));
  assert.ok(!S.ai.atRed(v) && !S.ai.atRed(w)); assert.equal(S.moved.length, 0); assert.equal(S.said.length, 0);
});

test('встроенный город: за стоп-линией на красном — не тормозит посреди перекрёстка, за перекрёстком — забывает', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  const S = setup(), { q } = S;
  S.setSignal(q, 0, 'red'); S.setSignal(q, 1, 'red'); // поперёк тоже красный (бывает при переключении): дело не в сигнале, а в том, где машина
  const u = S.car(S.q.x + 2, S.q.z + 4.2, Math.PI / 2, 5, { fi: 8, fj: 8, ti: 9, tj: 8, wait: 0 }); S.run(0.1); // уже на перекрёстке, за стоп-линией
  assert.equal(!!u.ai.go, true, 'уже за стоп-линией — доезжает'); assert.equal(S.ai.atRed(u), false);
  S.run(3.5); assert.ok(u.x > q.x + q.r, 'проехал перекрёсток'); assert.equal(S.said.length, 0, 'камера его не штрафует');
  // а красный загорелся, когда она только что тронулась с красного (стояла здесь же и уже выехала за линию): не штрафуют
  const S2 = setup(), r = east(S2, LINE + 0.5, 0); S2.setSignal(S2.q, 0, 'red'); S2.run(2);
  waits(S2, r, 'x'); S2.setSignal(S2.q, 0, 'green'); S2.run(1.2); S2.setSignal(S2.q, 0, 'red'); S2.run(0.1);
  assert.ok(r.x > S2.q.x - LINE && r.x < S2.q.x, 'уже за линией, но ещё на перекрёстке: ' + (r.x - S2.q.x).toFixed(1)); assert.ok(r.speed > 1.5 && !r.brake, 'и едет, не тормозя');
  S2.run(2.5); assert.ok(r.x > S2.q.x + S2.q.r, 'и доехал'); assert.equal(S2.said.length, 0, 'камера не штрафует того, кто тронулся на зелёном');
  // а кто в момент красного уже переехал стоп-линию на ходу, не останавливаясь (проскочил) — на него камера есть
  const S3 = setup(), x = east(S3, LINE - 1, 7); S3.setSignal(S3.q, 0, 'red'); S3.run(0.1);
  assert.equal(S3.said.length, 1, 'проскочил на красный — камера заметила'); assert.equal(S3.said[0][0], S3.q); assert.equal(S3.said[0][1], x);
  assert.equal(!!x.ai.go, true, 'и всё равно не встал посреди перекрёстка'); assert.ok(!S3.ai.atRed(x));
  S3.run(3); assert.ok(x.x > S3.q.x + S3.q.r, 'доехал'); assert.equal(S3.said.length, 1, 'за проезд штрафуют один раз, а не каждый кадр');
});

test('встроенный город: слишком долго на красном — едет сам, и камера штрафует водителя-бота', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  const S = setup(), { q, T } = S;
  at(S, q, 0, 'red', 15);
  const v = east(S, 24); S.run(5);
  waits(S, v, 'x');
  const t1 = S.when(q, 0, 'red', 15); assert.notEqual(t1, null); S.set(t1); assert.equal(S.signalOf(q, 1, 0), 'red');
  // держим красным: часы стоят, машина должна сама решиться через PATIENCE секунд (красный и в жизни не горит дольше 17 с, а она ждёт уже 5)
  let went = null, sec = 0;
  for (; sec < 40 && went == null; sec += 0.05) { S.pin(t1); regrid(); S.ai.updateCar(v, 0.05); T.update(0.05); if (v.speed > 0.5) went = sec; }
  assert.notEqual(went, null, 'поехал сам');
  assert.ok(went > 24 && went < 28, 'простояв на красном около 30 секунд всего: ' + went.toFixed(1) + ' после того, как встала');
  assert.equal(S.said.length, 1, 'камера заметила'); assert.equal(S.said[0][0], q); assert.equal(S.said[0][1], v);
  for (let k = 0; k < 4; k += 0.05) { S.pin(t1); regrid(); S.ai.updateCar(v, 0.05); T.update(0.05); }
  assert.ok(v.x > q.x + q.r, 'и поехал через перекрёсток: ' + (v.x - q.x).toFixed(1));
  assert.equal(S.said.length, 1, 'штраф — один раз');
  // а кто в очереди за ним — не «устаёт» никогда: у него перед носом стоит машина, и он ждёт, сколько нужно
  const S2 = setup(), p = east(S2, LINE + 0.5, 0), o = east(S2, 26); at(S2, S2.q, 0, 'red', 15); S2.run(14);
  const t2 = S2.when(S2.q, 0, 'red', 15); S2.set(t2);
  for (let k = 0; k < 45; k += 0.05) { S2.pin(t2); regrid(); S2.ai.updateCar(p, 0.05); S2.ai.updateCar(o, 0.05); S2.T.update(0.05); }
  assert.ok(p.speed < 0.3 && o.speed < 0.3 && S2.ai.atRed(o), 'и тот, и другой стоят и через 45 секунд: ' + [p, o].map((w) => w.speed.toFixed(2)));
  assert.ok(o.x < p.x - CAR_LEN, 'второй — за первым'); assert.equal(S2.moved.length, 0);
});

test('встроенный город: поворачивает на углу — его светофор не держит; на узле меняет улицу', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  const S = setup(), { q } = S;
  // поворачивает на углу квартала: подъезжает вдоль X к узлу (8, 8), где светофор красный, и свернёт там на улицу вдоль Z (next: вверх).
  // Путь после узла задан, как у каждой машины в игре (AI.placeCar)
  at(S, q, 0, 'red', 15); assert.equal(S.signalOf(q, 1, 0), 'red'); assert.equal(S.signalOf(q, 0, 1), 'red');
  const w = S.car(q.x - 24, q.z + 4.2, Math.PI / 2, 6, { fi: 7, fj: 8, ti: 8, tj: 8, next: [0, 1], wait: 0 }); w.id = 'w'; G.vehicles.push(w);
  let zAt = null, turned = null;
  for (let t = 0; t < 9; t += 0.05) {
    regrid(); S.ai.updateCar(w, 0.05);
    if (zAt == null && w.x > q.x - 6 && w.x < q.x + 6) zAt = w.z - q.z;
    if (turned == null && w.ry < 1.2 && w.x > q.x - 4) turned = t;
  }
  assert.ok(!S.ai.atRed(w) && !w.ai.go && !w.ai.red, 'светофор её не задержал и отметку «решила проехать» ей не ставил');
  assert.notEqual(turned, null, 'свернула вверх на узле, где горел красный');
  assert.ok(zAt > 2 && zAt < 7, 'поворачивала по правой стороне перекрёстка: z = ' + (zAt ?? 0).toFixed(1));
  assert.ok(w.z > q.z + 8 && Math.abs(w.x - (q.x - 4.2)) < 1.5 && w.ry < 0.35, 'и теперь едет вверх по новой улице: x = ' + (w.x - q.x).toFixed(1) + ', z = ' + (w.z - q.z).toFixed(1) + ', курс ' + w.ry.toFixed(2));
  assert.deepEqual([w.ai.fi, w.ai.fj], [8, 8]); assert.deepEqual([w.ai.ti, w.ai.tj], [8, 9], 'узел (8, 8) пройден, цель — (8, 9)');
  assert.equal(S.said.length, 0, 'и камера её не штрафует: она не проезжала на красный');
  // та же машина, но поворачивает не на светофоре, а на соседнем перекрёстке, где светофора нет, — её держит светофор, через который она едет
  const S1 = setup(); S1.street([8, 8]); S1.setSignal(S1.q, 0, 'red');
  const w1 = S1.car(S1.q.x - 30, S1.q.z + 4.2, Math.PI / 2, 6, { fi: 7, fj: 8, ti: 8, tj: 8, next: [0, 1], wait: 0 });
  S1.run(3); assert.ok(w1.speed < 0.3 && S1.ai.atRed(w1), 'на красном перед узлом, где она свернёт, она всё равно встала: ' + w1.speed.toFixed(2));

  // обычная машина, доехав до цели на узле, выбирает следующую улицу: светофора на её пути нет
  const S3 = setup(); S3.street(); const u = east(S3, 20, 5); u.id = 'u';
  assert.deepEqual([u.ai.fi, u.ai.fj, u.ai.ti, u.ai.tj], [7, 8, 8, 8], 'пока до узла далеко, едет к нему'); S3.run(1); assert.deepEqual([u.ai.fi, u.ai.fj], [7, 8]);
  S3.run(4);
  assert.deepEqual([u.ai.fi, u.ai.fj], [8, 8], 'доехала до узла (8, 8): ' + [u.ai.fi, u.ai.fj]);
  assert.notDeepEqual([u.ai.ti, u.ai.tj], [9, 8], 'и выбрала следующую улицу: ' + [u.ai.ti, u.ai.tj]);
  assert.ok(Math.abs(u.x - q.x) < LOT && Math.abs(u.z - q.z) < LOT, 'и осталась рядом: ' + (u.x - q.x).toFixed(1) + ', ' + (u.z - q.z).toFixed(1));

  // а у красного светофора на этом узле — не выбирает, пока не поедет (иначе сворачивала бы с улицы, стоя на красном)
  const S4 = setup(); at(S4, S4.q, 0, 'red', 15); const k = east(S4, 15, 5); k.id = 'k'; S4.run(6);
  assert.ok(k.speed < 0.3 && S4.ai.atRed(k), 'встала на красном у узла: ' + k.speed.toFixed(2));
  assert.ok(S4.q.x - k.x > LINE - 1 && S4.q.x - k.x < LINE + 1.5, 'у стоп-линии: ' + (S4.q.x - k.x).toFixed(2));
  assert.deepEqual([k.ai.fi, k.ai.fj, k.ai.ti, k.ai.tj], [7, 8, 8, 8], 'и стоит на своей улице: путь по-прежнему к узлу (8, 8)');
  at(S4, S4.q, 0, 'green', 8); S4.run(4, true);
  assert.ok(k.x > S4.q.x + S4.q.r, 'на зелёном поехала прямо через узел: ' + (k.x - S4.q.x).toFixed(1));
  assert.ok(!S4.ai.atRed(k));
});

test('карта GTA SA: перед красным встаёт вся очередь, на зелёном едут; светофор выше или ниже — не про него', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  // на карте GTA SA дорогу прямо по курсу машины даёт world.steer (упрощённая машина проверки не поворачивает сама, а путь по улицам не задан);
  // улиц встроенного города там нет. Светофор — перекрёсток q с радиусом, как бывает на этой карте (7 м)
  const R = 7;
  const S = setup({ gta: true }), { T, q } = S; S.street([8, 8, 0, R]);
  let tRedZ = null; for (let i = 0; i < 900 && tRedZ == null; i++) { const t = i / 10; if (T.signal(q, 0, 1) === 'red' && phaseOf(q, 1, t + 6) === 'red') tRedZ = t; }
  assert.notEqual(tRedZ, null, 'нашёлся красный для поперечной улицы'); S.set(tRedZ); assert.equal(T.signal(q, 0, 1), 'red');
  const a = south(S, 17.4, 6), b = south(S, 30, 6); delete a.ai.next; delete b.ai.next; S.run(6);
  assert.ok(q.z - a.z > R + CAR_LEN * 0.55 - 0.8 && q.z - a.z < R + CAR_LEN * 0.55 + 1.2 && a.speed < 0.3, 'встала у стоп-линии: ' + (q.z - a.z).toFixed(2) + ' м от центра, скорость ' + a.speed.toFixed(2));
  assert.ok(b.speed < 0.3 && b.z < a.z - CAR_LEN && a.z - b.z < CAR_LEN + 3, 'вторая стоит за ней: ' + (a.z - b.z).toFixed(1) + ' м между центрами, до перекрёстка ' + (q.z - b.z).toFixed(1) + ' м');
  assert.ok(S.ai.atRed(a) && S.ai.atRed(b)); assert.equal(S.moved.length, 0); assert.equal(S.said.length, 0);
  let tGreenZ = null; for (let i = 0; i < 900 && tGreenZ == null; i++) { const t = i / 10; if (T.signal(q, 0, 1) === 'green' && phaseOf(q, 1, t + 8) === 'green') tGreenZ = t; }
  assert.notEqual(tGreenZ, null, 'нашёлся длинный зелёный вдоль Z'); S.set(tGreenZ); assert.equal(T.signal(q, 0, 1), 'green'); S.run(8, true);
  assert.ok(a.z > q.z + q.r && b.z > q.z + q.r, 'обе проехали на зелёном: ' + [a, b].map((v) => (v.z - q.z).toFixed(1)));
  assert.ok(!S.ai.atRed(a) && !S.ai.atRed(b)); assert.equal(S.moved.length, 0);
  // проезжают и те, кто вдоль другой оси, — когда у них зелёный, а поперечные стоят
  const S1 = setup({ gta: true }); S1.street([8, 8, 0, R]);
  const t1 = S1.when(S1.q, 0, 'green', 6); assert.notEqual(t1, null); S1.set(t1); assert.equal(S1.T.signal(S1.q, 1, 0), 'green'); assert.equal(S1.T.signal(S1.q, 0, 1), 'red');
  const x1 = east(S1, 24, 6), z1 = south(S1, 26, 6); delete x1.ai.next; delete z1.ai.next; S1.run(6);
  assert.ok(x1.x > S1.q.x + R, 'вдоль X на зелёном проехала: ' + (x1.x - S1.q.x).toFixed(1));
  assert.ok(z1.speed < 0.3 && S1.ai.atRed(z1), 'а вдоль Z на красном стоит: ' + (S1.q.z - z1.z).toFixed(2));
  // светофор на мосту над машиной (или под ней) её не касается
  const S2 = setup({ gta: true }); S2.street([8, 8, 0, R]);
  at(S2, S2.q, 0, 'red', 6); const u = east(S2, 20, 6); delete u.ai.next; u.y = 9; const x0 = u.x; S2.run(2);
  assert.ok(u.x > x0 + 8 && !S2.ai.atRed(u) && !u.ai.go, 'проехала под светофором'); assert.equal(S2.said.length, 0);
  // и если светофор мигает жёлтым (после наезда на человека) — правил нет, все едут осторожно
  const S3 = setup({ gta: true }); S3.street([8, 8, 0, R]); at(S3, S3.q, 1, 'red', 8); S3.T.zap = { x: S3.q.x, z: S3.q.z, until: S3.T.t + 100 }; assert.notEqual(S3.signalOf(S3.q, 0, 1), 'red');
  const m = south(S3, 22, 6); delete m.ai.next; const z0 = m.z; S3.run(2);
  assert.ok(m.z > z0 + 8 && !S3.ai.atRed(m) && !m.ai.go, 'под мигающий жёлтый — едет, не вставая');
  // кто уже стоял на красном — под мигающий жёлтый трогается и проезжает
  const S4 = setup({ gta: true }); S4.street([8, 8, 0, R]); at(S4, S4.q, 1, 'red', 8);
  const k = south(S4, 26, 6); delete k.ai.next; S4.run(4); assert.ok(k.speed < 0.3 && S4.ai.atRed(k), 'стояла на красном');
  S4.T.zap = { x: S4.q.x, z: S4.q.z, until: S4.T.t + 100 }; assert.equal(S4.signalOf(S4.q, 0, 1), 'off'); S4.run(6);
  assert.ok(k.z > S4.q.z + R, 'а под мигающий жёлтый поехала и проехала: ' + (k.z - S4.q.z).toFixed(1)); assert.equal(S4.said.length, 0);
});

test('машины рядом: ИИ видит ту, что проехала сама в этом же кадре, и не видит ту, что далеко', () => {
  const S = setup(), { q } = S;
  const a = east(S, 30, 0), b = east(S, 12, 0); a.ai = { fi: 8, fj: 8, ti: 9, tj: 8, wait: 0 }; b.ai = { fi: 9, fj: 8, ti: 10, tj: 8, wait: 0 };
  // a стоит за b на той же полосе и должна её видеть, хотя b только что сама проехала кусок
  S.run(0.05);
  const seen = S.ai.around(a.x, a.z, 22); assert.ok(seen.includes(b) && seen.includes(a));
  assert.ok(!S.ai.around(a.x, a.z, 22).includes(S.car(q.x - 300, q.z - 300, 0, 0)), 'дальняя не попадает');
  // та же машина после того, как b сдвинулась без сетки
  b.x += 1; assert.ok(S.ai.around(a.x, a.z, 22).includes(b), 'нашлась там, где она сейчас');
  assert.equal(typeof nearbyVehicles, 'function', 'сетка игры на месте');
});

test('встроенный город: в очереди у красного стоят долго — никого не переносят; кто упёрся в препятствие — переносят через 12 секунд', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  const S = setup(), { q } = S;
  at(S, q, 0, 'red', 8);
  const a = east(S, LINE + 0.5, 0), b = east(S, 26), c = east(S, 40);
  const t = S.when(q, 0, 'red', 8); S.set(t); assert.equal(S.signalOf(q, 1, 0), 'red');
  // 8 секунд подряд — столько, сколько красный вообще может гореть, и ждать дольше ей не приходится (зелёный загорится раньше, чем
  // она «устанет»: PATIENCE = 30 секунд)
  for (let k = 0; k < 8; k += 0.05) { S.pin(t); regrid(); for (const v of [a, b, c]) S.ai.updateCar(v, 0.05); S.T.update(0.05); }
  assert.ok([a, b, c].every((v) => v.speed < 0.3 && S.ai.atRed(v)), 'все трое стоят: ' + [a, b, c].map((v) => v.speed.toFixed(2)));
  assert.deepEqual(S.placed, [], 'никого не перенесли'); assert.equal(S.moved.length, 0);
  assert.ok([a, b, c].every((v) => !(v.ai.wait > 12)), 'и ни одна не считается застрявшей: ' + [a, b, c].map((v) => (v.ai.wait || 0).toFixed(1)));
  // кто стоит в очереди не первым, тот ждёт и дольше: счётчик ожидания у него растёт, но это не затор — его не переносят
  const S1 = setup(); at(S1, S1.q, 0, 'red', 15); const p = east(S1, LINE + 0.5, 0), o = east(S1, 26); S1.run(6);
  const t1 = S1.when(S1.q, 0, 'red', 15); S1.set(t1);
  for (let k = 0; k < 40; k += 0.05) { S1.pin(t1); regrid(); S1.ai.updateCar(p, 0.05); S1.ai.updateCar(o, 0.05); S1.T.update(0.05); }
  assert.ok(S1.ai.atRed(o) && o.speed < 0.3 && o.x < p.x - CAR_LEN, 'второй в очереди стоит за первым и через 46 секунд красного: ' + o.speed.toFixed(2));
  assert.ok(!(o.ai.wait > 12) && !o.ai.go, 'застрявшим не считается и сам не едет: ' + (o.ai.wait || 0).toFixed(1)); assert.deepEqual(S1.placed, []);
  // а вот кто упёрся в препятствие (лежит на дороге, столб) — застрял (светофора на её пути нет)
  const S2 = setup(); S2.street();
  const stuck = east(S2, 32, 6);
  const pole = S2.car(S2.q.x - 18, S2.q.z + 4.2, 0, 0); pole.ai = null; // препятствие: оно не едет, и светофор ему не указ
  let movedAt = null, sec = 0;
  for (; sec < 20 && movedAt == null; sec += 0.05) { regrid(); S2.ai.updateCar(stuck, 0.05); if (S2.placed.length) movedAt = sec; }
  assert.notEqual(movedAt, null, 'застрявшую машину перенесли'); assert.ok(movedAt > 11.5 && movedAt < 12.5, 'примерно через 12 секунд после того, как встала: ' + movedAt.toFixed(1));
  assert.equal(S2.placed[0][0], stuck); assert.equal(S2.placed[0][1], 'затор'); assert.equal(stuck.movedWhat, 'затор');
});

test('машина трафика в другом городе: в GTA SA её ведёт world.steer, во встроенном городе — путь по улицам', { skip: 'проверка переписывается под новые правила светофоров' }, () => {
  const S = setup({ gta: true }), { q } = S; S.street(); // на карте GTA SA улиц встроенного города нет
  // на карте GTA SA в a нет пути по улицам (fi…tj) — ИИ узнаёт её по этому (в проверке у упрощённой машины он есть: здесь он убран)
  const v = south(S, 40, 6); delete v.ai.fi;
  assert.equal(v.ai.fi, undefined);
  let turned = 0; const steer = G.world.steer; G.world.steer = (w) => { if (w === v) turned++; return steer(w); };
  S.run(1); assert.ok(turned > 15, 'машиной на карте GTA SA правит world.steer, а не улицы встроенного города: ' + turned);
  // и на красном она встаёт — по тому, что ей ответит светофор (он здесь: перекрёсток q рядом)
  const S3 = setup({ gta: true }); S3.street([8, 8, 0, 7]); at(S3, S3.q, 1, 'red', 12); assert.equal(S3.signalOf(S3.q, 0, 1), 'red');
  const z = south(S3, 26, 6); delete z.ai.fi; S3.run(4);
  assert.ok(z.speed < 0.3 && S3.ai.atRed(z) && S3.q.z - z.z > 7 + CAR_LEN * 0.55 - 1.5, 'машина GTA SA встала на красном: ' + (S3.q.z - z.z).toFixed(2) + ', скорость ' + z.speed.toFixed(2));
  // встроенный город: world.steer её не трогает, она едет по своим улицам
  const S2 = setup(); S2.setSignal(S2.q, 0, 'green');
  const w = east(S2, 30, 6); let t2 = 0; G.world.steer = () => { t2++; return null; }; S2.run(1);
  assert.equal(t2, 0, 'машину встроенного города world.steer не трогает'); assert.ok(w.x > S2.q.x - 26, 'и она едет по своим улицам');
  // вдали от игрока (больше 260 м) машину переносят поближе — то, что делает AI.update на каждой машине трафика
  const far = S2.car(S2.q.x - 400, S2.q.z + 4.2, Math.PI / 2, 0); far.ai = { fi: 3, fj: 8, ti: 4, tj: 8, next: [1, 0], wait: 0 }; far.id = 'far';
  far.x = 330; far.z = 4.2; G.player.x = 0; G.player.z = 0; far.group = { visible: true }; S2.ai.peds = []; S2.ai.bots = [];
  S2.ai.traffic = [far]; S2.ai.update(0.05);
  assert.equal(far.moved, 1, 'дальнюю машину перенесли'); assert.equal(far.movedWhat, 'далеко');
});

