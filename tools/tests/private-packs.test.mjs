import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url);
const packs = JSON.parse(fs.readFileSync(new URL('www/assets/private.json', root), 'utf8'));
const ios = JSON.parse(fs.readFileSync(new URL('tools/ios/mapurls.json', root), 'utf8'));

test('public GTA SA pack manifest is valid and matches the iOS downloader list', () => {
  assert.equal(packs.packs.length, 6);
  assert.equal(ios.length, packs.packs.length);
  const ids = new Set();
  for (const p of packs.packs) {
    assert.match(p.id, /^[a-z0-9]{1,24}$/);
    assert.match(p.url, /^https:\/\//);
    assert.match(p.sha, /^[0-9a-f]{64}$/);
    assert.match(p.list, /^[0-9a-f]{64}$/);
    assert.ok(Number.isSafeInteger(p.size) && p.size > 0);
    assert.ok(['gtasa', 'gta'].includes(p.dir));
    assert.equal(ids.has(p.id), false);
    ids.add(p.id);
  }
  for (let i = 0; i < packs.packs.length; i++) {
    for (const key of ['id', 'url', 'size', 'sha', 'dir', 'list']) {
      assert.equal(ios[i][key], packs.packs[i][key], key + ' differs at package ' + i);
    }
  }
});
