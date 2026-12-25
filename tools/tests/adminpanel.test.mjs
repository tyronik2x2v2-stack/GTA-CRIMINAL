// Админ-панель: приложение в телефоне, слежка камерой, телепорт на дорогу.
// Браузерные модули в node не исполняются — проверяем структуру, как в interiors.test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const panel = read('../../www/js/adminpanel.js');
const phone = read('../../www/js/phone.js');
const server = read('../../server/server.js');
const net = read('../../www/js/net.js');
const player = read('../../www/js/player.js');
const gameplay2 = read('../../www/js/gameplay.js');

test('панель: приложение «Админ» видно только администраторам', () => {
  assert.ok(phone.includes("['admin', '🛡️', 'Админ', '#fa5252', () => (G.admin || 0) > 0]"), 'приложение в телефоне');
  assert.ok(phone.includes("case 'admin': this.close(); admp.open(); break;"), 'открытие панели');
  assert.ok(panel.includes("if (!G.admin)"), 'проверка прав в самой панели');
});

test('слежка: камера у наблюдаемого, персонаж администратора стоит', () => {
  assert.ok(panel.includes('G.specPed = r.ped'), 'цель слежки задаётся');
  assert.ok(player.includes('G.specPed && G.specPed.group?.parent'), 'камера и движение учитывают слежку');
  assert.ok(server.includes("case 'spec':"), 'сервер пишет слежку в админ-чат');
});

test('на дорогу: команда сервера и обработка у игрока', () => {
  assert.ok(server.includes("case 'toroad':"), '/toroad на сервере');
  assert.ok(net.includes("case 'toroad':"), 'клиент получает toroad');
  assert.ok(net.includes('roadSpotNear(pl.x, pl.z)'), 'игрок сам ищет ближайшую дорогу');
  assert.ok(panel.includes("cmd('toroad', [id])"), 'кнопка в панели');
});

test('все серверные админ-команды есть в клиентском списке пересылки', () => {
  const srvCmds = [...server.slice(server.indexOf('function command'), server.indexOf('async function banCmd')).matchAll(/case '([a-z0-9]+)':/g)].map((m) => m[1]);
  const li = gameplay2.indexOf('const list = [');
  const clientList = gameplay2.slice(li, gameplay2.indexOf('];', li));
  const missing = [...new Set(srvCmds)].filter((c) => !clientList.includes(`'${c}'`));
  assert.deepEqual(missing, [], `клиент не пересылает на сервер: ${missing.join(', ')}`);
});
