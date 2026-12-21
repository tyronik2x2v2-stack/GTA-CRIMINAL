// Запуск: node server/test-rp.mjs. Отдельная временная база, без реальных аккаунтов.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import WebSocket from 'ws';

const { version } = JSON.parse(await readFile(new URL('../www/version.json', import.meta.url)));
const dir = await mkdtemp(join(tmpdir(), 'vexorium-rp-'));
const port = 18000 + Math.floor(Math.random() * 10000);
const server = spawn(process.execPath, ['server.js'], {
  cwd: new URL('.', import.meta.url), env: { DATA_DIR: dir, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'],
});
const users = [];
async function connect(name, mode = 'reg') {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  const u = { ws, log: [], send: m => ws.send(JSON.stringify(m)) };
  users.push(u);
  ws.on('message', buf => {
    const m = JSON.parse(buf);
    if (m.t === 'chat') u.log.push(m);
    if (m.t === 'welcome' || m.t === 'authfail') ws.emit('auth', m);
  });
  await once(ws, 'open');
  u.send({ t: 'auth', name, pass: 'test-account', mode, v: version });
  const [welcome] = await once(ws, 'auth', { signal: AbortSignal.timeout(4000) });
  assert.equal(welcome.localRP, true, welcome.error);
  u.profile = welcome.profile;
  return u;
}
try {
  for await (const line of server.stdout.iterator({ destroyOnReturn: false })) {
    if (line.toString().includes('http://localhost:')) break;
  }
  const a = await connect('Andrey_Test');
  await connect('Boris_Test');
  await connect('Dima_Test');
  await connect('Anton_Test');
  await connect('Ivan_Test');
  [0, 8, 25, 26, 1].forEach((x, i) => users[i].send({ t: 'st', x, z: 0, i: i === 4 ? 'bank1' : '' }));
  await wait(150);
  for (const [k, text, recipients] of [['low', 'голос', [1]], ['scene', 'ветер', [1, 2]], ['greet', 'привет', [1, 2]], ['roll', '20', [0, 1, 2]], ['coin', '1', [0, 1, 2]], ['roll', '101', []]]) {
    a.send({ t: 'chat', k, text });
    await wait(675);
    const messages = users.map(u => u.log.splice(0));
    assert.deepEqual(messages.map(list => list.length), users.map((_, i) => +recipients.includes(i)), k);
    for (const i of recipients) {
      assert.equal(messages[i][0].k, k);
      assert.equal(messages[i][0].text, messages[1][0].text);
    }
    if (k === 'roll' && recipients.length) assert.match(messages[0][0].text, /· ([1-9]|1[0-9]|20) из 20$/);
    if (k === 'coin') assert.match(messages[0][0].text, /· (орёл|решка)$/);
  }
  for (const tourStops of [3, 15, 0]) a.send({ t: 'save', p: { ...a.profile, tourStops } });
  a.ws.close();
  await once(a.ws, 'close');
  const back = await connect('Andrey_Test', 'login');
  assert.equal(back.profile.tourStops, 15);
  console.log('Проверены радиусы 8 и 25 м, интерьеры, броски и сохранение экскурсии');
} finally {
  for (const u of users) u.ws.terminate();
  if (server.exitCode === null && server.kill()) await once(server, 'exit');
  await rm(dir, { recursive: true, force: true });
}
