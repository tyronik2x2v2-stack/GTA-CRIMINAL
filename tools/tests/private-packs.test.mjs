import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const { packs } = JSON.parse(fs.readFileSync(new URL('www/assets/private.json', root), 'utf8'));
const ios = JSON.parse(fs.readFileSync(new URL('tools/ios/mapurls.json', root), 'utf8'));

test('открытый список: карта, машины и жители GTA SA качаются без кода', () => {
  assert.deepEqual(packs.map((p) => p.dir), ['gtasa', 'gtasa', 'gtasa', 'gtasa', 'gta', 'gta']);
  assert.equal(new Set(packs.map((p) => p.id)).size, packs.length);
  for (const p of packs) {
    assert.match(p.id, /^[a-z0-9]{1,24}$/);
    assert.match(p.url, /^https:\/\//);
    assert.match(p.sha, /^[0-9a-f]{64}$/);
    assert.match(p.list, /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(p.size) && p.size > 0);
  }
});
// остальное на iPhone качает сама страница (www/js/gtafiles.js): так обновляются и уже установленные приложения
test('iPhone: приложение качает карту теми же пакетами', () => {
  const map = packs.filter((p) => p.dir === 'gtasa');
  assert.equal(ios.length, map.length);
  map.forEach((p, i) => { for (const key of ['id', 'url', 'size', 'sha', 'dir', 'list']) assert.equal(ios[i][key], p[key], key + ' differs at package ' + i); });
});
