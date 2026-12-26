// Второй сервер «Русская зима»: флаг VX_WORLD=ru, своя карта без GTA и вечная зима на клиенте.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const server = read('../../server/server.js');
const game = read('../../www/js/game.js');
const winter = read('../../www/js/winter.js');
const net = read('../../www/js/net.js');
const yaml = read('../../render.yaml');
const serversJson = JSON.parse(read('../../www/servers.json'));

test('сервер: мир RU — по пути /wsru (и форсом VX_WORLD=ru), флаг в status/welcome', () => {
  assert.ok(server.includes("process.env.VX_WORLD === 'ru'"), 'совместимый env-флаг');
  assert.ok(server.includes('/statusru'), 'статус мира RU на том же хосте');
  assert.ok(server.includes("W.id === 'ru'"), 'welcome несёт флаг мира');
  assert.ok(server.includes("ns: 'ru2'"), 'стор мира RU с префиксом ru2');
  assert.ok(net.includes('G.ruWorld = !!message.ru'), 'клиент запоминает флаг из welcome');
});

test('клиент: на русском зимнем сервере карта России качается паками, зима вечная', () => {
  assert.ok(game.includes("gtaNeed('gtaru')"), 'паки карты России нужны только миру RU');
  assert.ok(game.includes("packBytes('gtaru/' + name)"), 'карта открывается из скачанных паков');
  assert.ok(game.includes('Скачивание карты России'), 'прогресс скачивания');
  assert.ok(game.includes('if (!G.world) await loadCity('), 'при неудаче — встроенный город');
  assert.ok(winter.includes('(S.winter || G.ruWorld)'), 'зима круглый год');
});

test('инфраструктура: мир RU внутри основного сервиса, путь /wsru в списке серверов', () => {
  assert.ok(!yaml.includes('name: vexorium-ru'), 'отдельного сервиса больше нет — мир живёт в основном');
  assert.ok(yaml.includes('/wsru'), 'подсказка про второй мир в blueprint');
  const ru = serversJson.find((s) => s.url.endsWith('/wsru'));
  assert.ok(ru && ru.name.includes('Русская зима'), 'второй сервер в списке у игроков');
  const main = serversJson.find((s) => s.url.endsWith('/ws'));
  assert.equal(new URL(ru.url).host, new URL(main.url).host, 'оба мира — на одном хосте');
});
