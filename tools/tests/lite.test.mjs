// Лёгкий вид интерфейса: включается только на медленном устройстве и убирает всё размытие
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const www = new URL('../../www/', import.meta.url), classes = new Set(), mem = new Map();
globalThis.document = { documentElement: { classList: { toggle: (k, on) => (on ? classes.add(k) : classes.delete(k)) } } };
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
const L = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(new URL('js/lite.js', www), 'utf8')));
const run = (p, fps, sec) => { for (let i = 0; i < fps * sec; i++) if (p.tick(1000 / fps)) return i / fps; return -1; };

test('медленное устройство замечается, быстрое и одиночный рывок — нет', () => {
  assert.equal(run(new L.Pace(), 60, 30), -1); assert.ok(run(new L.Pace(), 20, 30) > 3);
  const p = new L.Pace(); run(p, 60, 6); assert.equal(run(p, 20, 1.5), -1); assert.equal(run(p, 60, 20), -1);
  const nap = new L.Pace(); run(nap, 20, 5); assert.equal(nap.tick(5000), false); assert.equal(nap.bad, 0);
});

test('графика ниже высокой — без размытия; медленное устройство помнится', () => {
  L.setPlain(true); assert.ok(classes.has('lite')); L.setPlain(false); assert.ok(!classes.has('lite') && !L.isLite());
  L.tooSlow(); assert.ok(classes.has('lite') && L.isLite() && Number(mem.get('vx_lite')) > 0); L.setPlain(false); assert.ok(classes.has('lite'));
});

test('каждое размытие выключается в лёгком виде', () => {
  const css = ['style.css', 'map.css', 'shop.css', 'hud.css'].map((f) => fs.readFileSync(new URL('css/' + f, www), 'utf8')).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  const off = /((?:html\.lite [^,{]+,?\s*)+)\{ backdrop-filter: none/.exec(css)[1];
  for (const [, sel] of css.matchAll(/([^{}]+)\{[^{}]*backdrop-filter: blur/g)) assert.ok(off.includes('html.lite ' + sel.trim()), sel.trim() + ' размывает фон и в лёгком виде');
});
