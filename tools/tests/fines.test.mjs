// Штрафы: выписывание, оплата, казна; сервер хранит их в сохранении, проверяет и не даёт раздуть
// (этот файл проверяется раньше остальных и ставит загрузчик «three», которым потом пользуется carbody.test.mjs)
// Модули игры тянут браузер, поэтому здесь они грузятся после заглушки DOM (как в carbody.test.mjs);
// запускать через tools/test.sh — он подставляет 'three' из www/lib
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const noop = () => {}, els = new Map();
const el = () => new Proxy(function () {}, { get: (t, k) => (k === 'style' ? { setProperty: noop } : k === 'classList' ? { add: noop, remove: noop, toggle: noop, contains: () => false } : k === Symbol.toPrimitive ? () => '' : k === 'width' || k === 'height' ? 1 : el()), apply: () => el(), set: () => true });
globalThis.window ??= globalThis; globalThis.addEventListener ??= noop; globalThis.localStorage ??= { getItem: () => null, setItem: noop, removeItem: noop };
globalThis.document ??= { createElement: el, getElementById: (id) => { if (id === 'chat-lines') return null; if (!els.has(id)) els.set(id, el()); return els.get(id); }, querySelector: () => el(), querySelectorAll: () => [], addEventListener: noop, body: el(), documentElement: el(), hidden: false };
for (const k of ['setInterval', 'setTimeout']) { const f = globalThis[k]; globalThis[k] = (...a) => { const t = f(...a); t.unref?.(); return t; }; }

// «three» в браузере подставляет importmap, а в node его нет (кроме запуска через tools/test.sh) — ставим свой загрузчик прямо здесь,
// чтобы проверка работала и при обычном «node --test»
if (!fs.existsSync(new URL('../../node_modules/three', import.meta.url))) {
  await import('../three-register.mjs');
}
const { G } = await import('../../www/js/state.js');
const F = await import('../../www/js/fines.js');
const { fineSum, fineCount, addFine, treasury, payFines, autoPayFines, sayDebt, nearestAtm, markAtm } = F;
const { newProfile, migrateProfile } = await import('../../www/js/storage.js');
const fresh = (o = {}) => Object.assign(newProfile('Ivan_Petrov', 'm', 0, 20), { cash: 300, bank: 1000, level: 4 }, o);

test('новый профиль и старые сохранения получают поля штрафов', () => {
  const p = fresh(); assert.deepEqual([p.fines, p.paidFines, p.bankLog, p.fineTotal, p.fineN, p.treasury, p.treasuryN], [[], [], [], 0, 0, 0, 0]);
  const old = { name: 'Old_Man', cash: 5 }; migrateProfile(old); assert.deepEqual([old.fines, old.paidFines, old.bankLog, old.treasury, old.fineTotal], [[], [], [], 0, 0]);
});

test('штраф: сумма в пределах, не больше 25 неоплаченных, лишние уходят в казну', () => {
  G.profile = fresh(); const a = addFine({ sum: 5, reason: 'x'.repeat(200), by: 'Камера', kind: 'light' });
  assert.equal(a.sum, 50); assert.equal(a.reason.length, 80); assert.equal(fineSum(), 50);
  const b = addFine({ sum: 99999, by: 'Суд', kind: 'court' }); assert.equal(b.sum, 10000);
  for (let i = 0; i < 30; i++) addFine({ sum: 100, by: 'Патруль' });
  assert.equal(fineCount(), 25); assert.equal(G.profile.treasury, 50 + 10000 + 3000 - 25 * 100, 'вытесненные штрафы пополняют казну'); assert.equal(G.profile.fineN, 32); assert.equal(G.profile.fineTotal, 50 + 10000 + 3000);
  assert.equal(new Set(G.profile.fines.map((f) => f.id)).size, 25, 'у каждого штрафа свой номер');
});

test('оплата: картой или наличными, без денег — отказ; чек и казна', () => {
  const p = G.profile = fresh({ cash: 500 }); const f = addFine({ sum: 400, by: 'Офицер' }), g = addFine({ sum: 600, by: 'Суд', kind: 'court' });
  const bad = payFines([f], 'safe'); assert.equal(bad.ok, false); assert.deepEqual([p.cash, p.bank, fineCount()], [500, 1000, 2], 'неизвестный источник ничего не списывает');
  assert.equal(payFines([f], 'cash').ok, true); assert.deepEqual([p.cash, p.fines.length, p.treasury, p.paidFines.length], [100, 1, 400, 1]);
  assert.match(payFines([g], 'cash').err, /наличных/); assert.equal(fineCount(), 1, 'неудачная оплата ничего не меняет');
  const r = payFines(p.fines, 'bank'); assert.deepEqual([r.ok, r.sum, p.bank, fineCount(), p.treasury], [true, 600, 400, 0, 1000]);
  assert.equal(payFines([g], 'bank').ok, false, 'дважды не платится');
  assert.equal(p.paidFines.length, 2);
  for (let i = 0; i < 40; i++) { addFine({ sum: 50 }); payFines(p.fines, 'bank'); }
  assert.ok(p.paidFines.length <= 20, 'помним не больше 20 чеков');
  p.bank = 100000; for (let i = 0; i < 25; i++) { addFine({ sum: 50 }); assert.equal(payFines(p.fines, 'bank').ok, true); }
  assert.equal(p.paidFines.length, 20); assert.ok(p.paidFines.every((x) => x.sum === 50), 'остались последние');
  const n = p.treasuryN; treasury(-5); assert.equal(p.treasuryN, n + 1, 'счётчик операций только растёт');
});

test('PayDay: банк списывает то, что помещается на карту', () => {
  const p = G.profile = fresh({ bank: 700 }); addFine({ sum: 300 }); addFine({ sum: 900 }); addFine({ sum: 400 });
  assert.equal(autoPayFines(), 700); assert.deepEqual([p.bank, fineCount(), fineSum()], [0, 1, 900]);
  assert.equal(autoPayFines(), 0); p.bank = 1000; assert.equal(autoPayFines(), 900); assert.equal(p.bank, 100);
});

test('метка на ближайший банкомат', () => {
  G.profile = fresh(); G.world = { pois: [{ type: 'shop', name: 'Магазин', x: 1, z: 0 }, { type: 'atm', name: 'Банкомат', x: 30, z: 0, y: 2 }, { type: 'bank', name: 'Банк', x: 90, z: 0 }] }; G.player = { x: 0, z: 0 }; G.waypoint = null;
  assert.equal(nearestAtm().name, 'Банкомат'); assert.equal(markAtm().name, 'Банкомат'); assert.deepEqual([G.waypoint.x, G.waypoint.z], [30, 0]);
  G.player = { x: 80, z: 0 }; assert.equal(nearestAtm().name, 'Банк');
  assert.equal(sayDebt('[Штрафы]', {}), false); assert.equal(sayDebt('[Штрафы]', { fines: [{ sum: 200 }] }), true);
  G.world = { pois: [] }; assert.equal(nearestAtm(), null); assert.equal(markAtm(), null); G.world = undefined; G.profile = fresh({ fines: [{ id: 1, sum: 200, by: 'Камера' }] }); assert.equal(sayDebt(), true);
});

test('сервер: штрафы в сохранении проверяются, лишнее отбрасывается, казна не уменьшается и не растёт скачком', () => {
  const src = fs.readFileSync(new URL('../../server/server.js', import.meta.url), 'utf8'), i = src.indexOf('const fineKind'), j = src.indexOf('// Проверка сохранения от клиента');
  assert.ok(i > 0 && j > i, 'finesIn есть в server.js'); assert.match(src, /finesIn\(np, incoming, old\);/);
  assert.match(src, /fines: \[\], paidFines: \[\], fineTotal: 0, fineN: 0, treasury: 0, treasuryN: 0, bankLog: \[\]/);
  const int = (v, lo, hi, d = lo) => Math.max(lo, Math.min(hi, Math.floor(Number.isFinite(v) ? v : d))), clip = (t, n) => String(t ?? '').replace(/[\u0000-\u001f]/g, '').slice(0, n);
  const finesIn = new Function('int', 'clip', src.slice(i, j) + '; return finesIn;')(int, clip);
  const np = {}, old = { treasury: 500, fineN: 2 };
  finesIn(np, { fines: [{ id: 5, sum: 400, reason: 'Проезд\u0000 на красный', by: 'Камера', kind: 'hack', officer: 'x', at: 1, evil: '<script>' }, { sum: 49 }, 'junk', { sum: 99999 }], paidFines: [{ sum: 300, by: 'Суд' }, { sum: 0 }], treasury: 100, treasuryN: 1e9, fineN: 2 + 1e6, fineTotal: 'x', bankLog: [{ text: 'Снято', sum: 100, at: 5, dir: 'in' }, null] }, old);
  assert.equal(np.fines.length, 2); assert.deepEqual(np.fines[0], { id: 5, sum: 400, reason: 'Проезд на красный', by: 'Камера', kind: 'police', officer: 0, at: 1 }); assert.equal('evil' in np.fines[0], false); assert.equal(np.fines[1].sum, 10000);
  assert.deepEqual(np.paidFines, [{ sum: 300, reason: '', by: 'Суд', at: 0 }]); assert.equal(np.treasury, 500); assert.equal(np.treasuryN, 60); assert.equal(np.fineN, 62); assert.equal(np.fineTotal, 0);
  assert.deepEqual(np.bankLog, [{ text: 'Снято', sum: 100, at: 5 }]);
  const n2 = {}; finesIn(n2, {}, {}); assert.deepEqual([n2.fines, n2.paidFines, n2.bankLog], [[], [], []]); assert.equal(n2.treasury, 0);
  const n3 = {}; finesIn(n3, { treasury: 650 }, { treasury: 500 }); assert.equal(n3.treasury, 650);
});

test('сервер: штраф полицейского живёт до оплаты, подтверждение оплаты — только на выписанный', () => {
  const src = fs.readFileSync(new URL('../../server/server.js', import.meta.url), 'utf8');
  assert.match(src, /to\.finesOut = /); assert.match(src, /if \(k < 0\) return;\s*\n\s*n = Math\.min\(list\[k\]\.sum,/);
  assert.doesNotMatch(src, /p\.fine\.until/, 'больше нет штрафа, который сгорает через две минуты');
  // лишние действия не тянут за собой модули с циклическими ссылками
  for (const [f, need] of [['traffic.js', /addFine\(\{ sum, reason, by, kind: 'light' \}\)/], ['store.js', /payFines\(/], ['rp.js', /addFine\(\{ sum, reason, by: m\.name, kind: 'police', officer: m\.from \}\)/], ['police.js', /addFine\(\{ sum: fine, reason: 'Штраф суда'/],
    ['gameplay.js', /autoPayFines\(\)/], ['chat.js', /sayDebt\(/], ['phone.js', /fineSum\(\)/], ['crime.js', /G\.traffic\?\.accident\(ped\.x, ped\.z\)/]]) {
    const s = fs.readFileSync(new URL('../../www/js/' + f, import.meta.url), 'utf8');
    assert.match(s, /from '\.\/fines\.js'|G\.traffic\?\.accident/, f + ' связан со штрафами'); assert.match(s, need, f);
  }
});
