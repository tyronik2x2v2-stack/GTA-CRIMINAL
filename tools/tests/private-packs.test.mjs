import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const { packs } = JSON.parse(fs.readFileSync(new URL('www/assets/private.json', root), 'utf8'));
const ios = JSON.parse(fs.readFileSync(new URL('tools/ios/mapurls.json', root), 'utf8'));

test('открытый список: карта, машины и жители GTA SA качаются без кода', () => {
  assert.deepEqual(packs.map((p) => p.dir), ['gtasa', 'gtasa', 'gtasa', 'gtasa', 'gta', 'gta', 'gtaru', 'gtaru']);
  assert.equal(new Set(packs.map((p) => p.id)).size, packs.length);
  for (const p of packs) {
    assert.match(p.id, /^[a-z0-9]{1,24}$/);
    assert.match(p.url, /^https:\/\//);
    assert.match(p.sha, /^[0-9a-f]{64}$/);
    if (p.dir !== 'gtaru') assert.match(p.list, /^[0-9a-f]{64}$/); // у паков карты России (CI) хеш списка не считается — рантайм читает только sha
    assert.ok(Number.isSafeInteger(p.size) && p.size > 0);
  }
});
test('карта «Русской зимы»: паки rumap1/rumap2 зарегистрированы по релизу rumap-packs', () => {
  const res = JSON.parse(fs.readFileSync(new URL('tools/rumap/result.json', root), 'utf8'));
  const ru = packs.filter((p) => p.dir === 'gtaru');
  assert.deepEqual(ru.map((p) => p.id), res.packs.map((p) => p.id));
  ru.forEach((p, i) => { assert.equal(p.size, res.packs[i].size); assert.equal(p.sha, res.packs[i].sha); assert.ok(p.url.includes('/releases/download/rumap-packs/' + p.id + '.bin'), p.url); });
});
// остальное на iPhone качает сама страница (www/js/gtafiles.js): так обновляются и уже установленные приложения
test('iPhone: приложение качает карту теми же пакетами', () => {
  const map = packs.filter((p) => p.dir === 'gtasa');
  assert.equal(ios.length, map.length);
  map.forEach((p, i) => { for (const key of ['id', 'url', 'size', 'sha', 'dir', 'list']) assert.equal(ios[i][key], p[key], key + ' differs at package ' + i); });
});
