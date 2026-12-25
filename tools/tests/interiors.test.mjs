// Интерьеры и маркеры: новые комнаты (бар/кафе/одежда/спортзал/автосервис) и декор точек.
// Браузерные модули в node не исполняются — проверяем структуру файлов, как в lite.test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const interiors = read('../../www/js/interiors.js');
const gameplay = read('../../www/js/gameplay.js');
const entities = read('../../www/js/entities.js');
const places = read('../../www/js/gtasa-places.js');

test('интерьеры: бар, закусочная, одежда, спортзал и автосервис описаны', () => {
  for (const k of ['bar', 'food', 'clothes', 'gym', 'service']) {
    assert.match(interiors, new RegExp(`\\n  ${k}: \\{`), `DEFS.${k}`);
    assert.ok(interiors.includes(`${k}: '${k}'`), `TYPE2KEY.${k}: вход в здание`);
  }
  for (const fn of ['F.counter', 'b.npc(', 'b.pt(', 'b.exitDoor(']) assert.ok(interiors.includes(fn), fn);
});

test('спортзал: точки на карте и обработчик в игре', () => {
  assert.equal((places.match(/"type":"gym"/g) || []).length, 2);
  assert.ok(gameplay.includes("gym: () => this.gymStub()"));
  assert.ok(gameplay.includes("gym: 'Спортзал'"));
  assert.ok(gameplay.includes("bar: () => this.barMenu()"));
  assert.ok(gameplay.includes("food: () => this.shop()"));
  assert.ok(gameplay.includes("service: () => this.workshop()"));
});

test('маркеры: столб света, иконка типа и название у каждой точки', () => {
  assert.ok(entities.includes('export function poiDeco'));
  assert.ok(entities.includes('AdditiveBlending'), 'столб света аддитивный');
  assert.ok(gameplay.includes('poiDeco(m, poi.type'), 'декор вешается в addPoiPoint');
  assert.ok(gameplay.includes('m.userData.icon'), 'иконка покачивается в обновлении');
});
