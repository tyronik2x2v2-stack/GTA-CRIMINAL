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

test('сервер: режим ru включается env и отдаётся в status/welcome', () => {
  assert.ok(server.includes("process.env.VX_WORLD === 'ru'"), 'флаг сервера');
  assert.ok(server.includes('ru: RU_WORLD ? 1 : 0'), 'флаг в ответах сервера');
  assert.ok(net.includes('G.ruWorld = !!message.ru'), 'клиент запоминает флаг из welcome');
});

test('клиент: на русском зимнем сервере пропускается карта GTA, зима вечная', () => {
  assert.ok(game.includes('G.world = G.ruWorld ? null : await GtaWorld.open'), 'своя карта принудительно');
  assert.ok(winter.includes('(S.winter || G.ruWorld)'), 'зима круглый год');
});

test('инфраструктура: второй сервис vexorium-ru и запись в списке серверов', () => {
  assert.ok(yaml.includes('name: vexorium-ru'), 'сервис в blueprint');
  assert.ok(yaml.includes('value: ru'), 'VX_WORLD=ru у второго сервиса');
  assert.ok(yaml.includes('VX_NS') && yaml.includes('та же строка Neon'), 'второй сервер — VX_NS в той же базе, всё с нуля, без Neon');
  const ru = serversJson.find((s) => s.url.includes('vexorium-ru'));
  assert.ok(ru && ru.name.includes('Русская зима'), 'второй сервер в списке у игроков');
});
