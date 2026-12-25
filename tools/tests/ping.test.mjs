import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { httpOf, pingOnce, middle, addPing } from '../../www/js/ping.js';

test('пинг — один обмен по открытому соединению, а не вместе с подключением', async (t) => {
  const seen = new Set(); const srv = http.createServer((q, r) => { const first = !seen.has(q.socket); seen.add(q.socket); setTimeout(() => { r.writeHead(200, { 'content-type': 'application/json' }); r.end('{"online":0}'); }, first ? 300 : 40); });
  t.after(() => { srv.closeAllConnections(); srv.close(); }); await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); const url = `ws://127.0.0.1:${srv.address().port}/ws`, h = httpOf(url), s = {};
  assert.ok(await pingOnce(h) > 250, 'первый запрос — вместе с подключением'); for (let i = 0; i < 4; i++) addPing(s, await pingOnce(h)); assert.ok(seen.size <= 2, 'новых соединений на каждый замер нет: ' + seen.size); assert.ok(s.ping >= 38 && s.ping < 120, String(s.ping));
});
test('один скачок число не портит, старые замеры уходят', () => {
  assert.equal(middle([50, 900, 52]), 52); assert.equal(middle([40, 60]), 50); const s = {}; for (const x of [50, 51, 900, 49, 52]) addPing(s, x); assert.equal(s.ping, 51); for (let i = 0; i < 5; i++) addPing(s, 120); assert.equal(s.ping, 120); assert.equal(s.pings.length, 5);
  assert.equal(httpOf('wss://a.b/ws'), 'https://a.b'); assert.equal(httpOf('ws://1.2.3.4:5/ws/'), 'http://1.2.3.4:5');
});
