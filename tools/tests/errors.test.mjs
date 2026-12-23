// Причины сбоев и поведение после вылета: www/js/errors.js, www/js/crash.js
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const load = (f) => import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('../../www/js/' + f, import.meta.url), 'utf8')));
const { kindOf, explain, httpError, GameError } = await load('errors.js'), { afterCrash } = await load('crash.js');
const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const high = () => ({ graphics: 'high', drawDistance: 400, streamDistance: 1200, shadows: true });

test('нехватка памяти отличается от сети, таймаута, ответа сервера и повреждённого файла', () => {
  for (const [e, kind] of [
    [new RangeError('Array buffer allocation failed'), 'memory'],
    [new RangeError('Out of memory'), 'memory'],
    [new GameError('video', 'x'), 'video'],
    [new TypeError('Failed to fetch'), 'net'],
    [new TypeError('Load failed'), 'net'],
    [new DOMException('aborted', 'AbortError'), 'timeout'],
    [httpError(503, 'карта'), 'http'],
    [httpError(404, 'карта'), 'missing'],
    [new SyntaxError('Unexpected end of JSON input'), 'data'],
    [new RangeError('Offset is outside the bounds of the DataView'), 'data'],
    [new DOMException('The source image could not be decoded.', 'InvalidStateError'), 'data'],
    [new TypeError("Cannot read properties of undefined (reading 'x')"), 'other'],
    [null, 'other'],
  ]) assert.equal(kindOf(e), kind, String(e));
});
test('слово «память» есть только в сообщениях о памяти', () => {
  for (const e of [new TypeError('Failed to fetch'), httpError(500, 'карта'), new SyntaxError('x'), new Error('что-то'), new DOMException('t', 'TimeoutError')]) assert.doesNotMatch(explain(e), /памят/);
  assert.match(explain(new RangeError('Array buffer allocation failed')), /памят/);
});
test('одиночный сбой страницы не меняет графику и не называется нехваткой памяти', () => {
  for (const crash of [1, { memory: false }, { memory: false, away: true }]) {
    const s = high(), r = afterCrash(crash, s, store());
    assert.deepEqual(s, high()); assert.equal(r.changed, false); assert.doesNotMatch(r.text, /памят/);
  }
});
test('свёрнутая игра, выгруженная много раз, графику не теряет', () => {
  const s = high(), st = store();
  for (let i = 0; i < 5; i++) afterCrash({ memory: false, away: true }, s, st, 1000 + i);
  assert.deepEqual(s, high());
});
test('подтверждённая нехватка памяти снижает графику на ступень', () => {
  const s = high(), st = store();
  assert.match(afterCrash({ memory: true }, s, st, 1000).text, /не хватило памяти/); assert.equal(s.graphics, 'medium');
  afterCrash({ memory: true }, s, st, 2000); assert.equal(s.graphics, 'low');
  const r = afterCrash({ memory: true }, s, st, 3000); assert.equal(r.changed, false); assert.match(r.text, /уже минимальная/);
});
test('несколько сбоев подряд снижают графику, но памятью не называются; старые сбои не считаются', () => {
  const s = high(), st = store();
  afterCrash(1, s, st, 1000); const r = afterCrash(1, s, st, 60000); assert.equal(s.graphics, 'medium'); assert.doesNotMatch(r.text, /памят/);
  const t = high(), u = store(); afterCrash(1, t, u, 1000); afterCrash(1, t, u, 3600000); assert.equal(t.graphics, 'high');
});
