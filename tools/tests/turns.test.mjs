// Текстуры карты читаются понемногу: игра не замирает, но ничего не теряется и порядок прежний
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const { Turns } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../../www/js/turns.js', import.meta.url), 'utf8')));

// часы и таймеры ненастоящие: каждое дело «занимает» cost миллисекунд
function bench(opt = {}) {
  const w = { t: 0, q: [], gaps: [] }; const T = new Turns({ now: () => w.t, later: (f, g) => { w.q.push(f); w.gaps.push(g); }, hidden: () => !!opt.hidden });
  T.fast = opt.fast || 0; const order = [], all = []; for (let i = 0; i < 100; i++) all.push(T.run(() => { w.t += 1; order.push(i); return i * 2; }));
  const runs = []; while (w.q.length) { const t = w.t; w.q.shift()(); runs.push(w.t - t); } return { T, w, order, all, runs };
}

test('подряд — не дольше отведённого, с паузой на кадр, и всё по порядку', async () => {
  const { T, w, order, all, runs } = bench(); assert.ok(Math.max(...runs) <= 4, 'самый длинный кусок: ' + Math.max(...runs)); assert.ok(w.gaps.slice(1).every((g) => g === 8));
  assert.deepEqual(order, Array.from({ length: 100 }, (_, i) => i)); assert.deepEqual(await Promise.all(all), order.map((i) => i * 2)); assert.equal(T.on, false);
});
test('на экране загрузки пауз нет, в свёрнутой игре — всё сразу', () => {
  const f = bench({ fast: 1 }); assert.ok(f.runs.length <= 4 && f.w.gaps.every((g) => g === 0)); assert.equal(bench({ hidden: true }).runs.length, 1);
});
test('ошибка одного дела не останавливает остальные, очередь запускается снова', async () => {
  const q = []; const T = new Turns({ now: () => 0, later: (f) => q.push(f), hidden: () => false }); const a = T.run(() => { throw new Error('нет файла'); }), b = T.run(() => 5); a.catch(() => {}); while (q.length) q.shift()();
  await assert.rejects(a, /нет файла/); assert.equal(await b, 5); const c = T.run(() => 7); while (q.length) q.shift()(); assert.equal(await c, 7);
});
