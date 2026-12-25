// Два мира в одном процессе: /ws (основной) и /wsru («Русская зима») — всё изолировано.
// Один и тот же ник регистрируется в ОБОИХ мирах, игроки миров друг друга не видят,
// в файлах хранилища ключи RU — только с префиксом ru2:.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';

const canRun = typeof WebSocket === 'function' && existsSync(new URL('../../server/node_modules/ws/package.json', import.meta.url));
const freePort = () => new Promise((res) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => res(p)); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitStatus(port, path, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    try { const r = await fetch(`http://127.0.0.1:${port}${path}`); if (r.ok) return await r.json(); } catch {}
    await sleep(200);
  }
  return null;
}

test('два мира в одном процессе изолированы', { skip: !canRun && 'нужны server/node_modules и глобальный WebSocket' }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vxmv-'));
  const port = await freePort();
  const srv = spawn(process.execPath, ['server/server.js'], {
    cwd: new URL('../..', import.meta.url).pathname,
    env: { ...process.env, DATA_DIR: dir, PORT: String(port), DATABASE_URL: '', VX_WORLD: '', VX_NS: '' },
    stdio: 'ignore',
  });
  t.after(() => { try { srv.kill('SIGKILL'); } catch {} });
  const main = await waitStatus(port, '/status');
  assert.ok(main, 'сервер не поднялся');
  const ru = await waitStatus(port, '/statusru');
  assert.equal(main.ru, 0);
  assert.equal(ru.ru, 1);
  assert.match(ru.name, /Русская зима/);

  const reg = (path) => new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    const seen = [];
    ws.onopen = () => ws.send(JSON.stringify({ t: 'auth', mode: 'reg', name: 'Test_Multiverse', pass: 'test1234', v: '99.0.0' }));
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data); seen.push(m.t);
      if (m.t === 'welcome') resolve({ ok: true, ru: m.ru, ws, seen });
      if (m.t === 'authfail') resolve({ ok: false, err: m.error, ws, seen });
    };
    ws.onerror = () => resolve({ ok: false, err: 'ws error', ws, seen });
    setTimeout(() => resolve({ ok: false, err: 'timeout', ws, seen }), 8000);
  });

  const a = await reg('/ws');
  assert.equal(a.ok, true, `MAIN reg: ${a.err}`); assert.equal(a.ru, 0);
  const b = await reg('/wsru');
  assert.equal(b.ok, true, `RU reg (тот же ник): ${b.err}`); assert.equal(b.ru, 1);
  await sleep(1200);
  assert.ok(!a.seen.includes('join'), 'игрок RU не должен быть виден в MAIN'); // join нового игрока шлётся только своему миру
  a.ws.close(); b.ws.close();
  await sleep(400);
  srv.kill('SIGTERM');
  await sleep(1500); // обработчик SIGTERM в сторах успевает сбросить файлы

  const mfile = JSON.parse(readFileSync(join(dir, 'db.json'), 'utf8'));
  const rfile = JSON.parse(readFileSync(join(dir, 'db-ru2.json'), 'utf8'));
  assert.deepEqual(Object.keys(mfile.accounts), ['test_multiverse']);
  assert.deepEqual(Object.keys(rfile.accounts), ['ru2:test_multiverse']);
  assert.ok(Object.keys(rfile.kv).length > 0 && Object.keys(rfile.kv).every((k) => k.startsWith('ru2:')), 'KV RU — только с префиксом');
  assert.ok(Object.keys(mfile.kv).every((k) => !k.includes(':')), 'KV MAIN — без префиксов');
});
