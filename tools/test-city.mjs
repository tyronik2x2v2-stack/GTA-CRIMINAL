// Запуск из корня проекта: node tools/test-city.mjs (Node 22.7+).
import assert from 'node:assert/strict';
import { N, CELL, HALF, BORDER, AREAS, core, areaAt, address, addressPoint, blockCenter } from '../www/js/districts.js';
import { ZONES, zoneAt } from '../www/js/zones.js';

assert.equal(N, 24);
assert.equal(HALF, 936);
assert.equal(ZONES.length, 59);
const codes = new Set();
for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
  const x = blockCenter(i), z = blockCenter(j);
  const code = address(x, z);
  codes.add(code);
  const target = addressPoint(code.toLowerCase());
  assert.equal(address(target.x, target.z), code);
  assert.equal(target.x, x);
  assert.ok(target.z - z > 29 && target.z - z < 32);
  if (core(i, j)) {
    assert.equal(areaAt(i, j), null);
    assert.equal(x, (i - BORDER - 7.5) * CELL);
    assert.equal(z, (j - BORDER - 7.5) * CELL);
    const id = Math.floor((i - BORDER) / 2) + Math.floor((j - BORDER) / 2) * 8;
    assert.equal(zoneAt(x, z)?.id, [7, 27, 28, 35, 36].includes(id) ? undefined : id);
  } else {
    assert.ok(AREAS.includes(areaAt(i, j)));
    assert.equal(zoneAt(x, z), null);
  }
}
assert.equal(codes.size, 576);
for (const code of ['A0', 'A25', 'Y1', 'A01', '1A', 'AA1', '']) assert.equal(addressPoint(code), null);
for (const area of AREAS) assert.equal(areaAt(area.i, area.j), area);
assert.deepEqual(AREAS.map(a => a.id), ['harbor', 'wind', 'solar', 'lagoon']); // Биты профиля
console.log('Проверено 576 адресов, 59 территорий, 4 района');
