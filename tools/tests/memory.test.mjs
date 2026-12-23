// Память и состав сборок: то, что легко сломать незаметно
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../', import.meta.url), read = (f) => fs.readFileSync(new URL(f, root), 'utf8');
const assets = read('www/js/assets.js'), game = read('www/js/game.js'), map = read('www/js/gtasa-map.js');

test('на старте читаются не все персонажи', () => {
  const all = eval(assets.match(/const CHARS = (\[.*?\]);/s)[1]), b = eval('(' + assets.match(/CHAR_BUDGET = (\{.*?\} \});/s)[1] + ')');
  assert.ok(b.low.total < b.medium.total && b.medium.total <= all.length / 2, 'предел моделей в памяти');
  const load = assets.slice(assets.indexOf('export async function loadAssets'), assets.indexOf('export async function loadCity'));
  assert.match(load, /startChars\(/); assert.doesNotMatch(load, /of CHARS\)/);
});
test('встроенный город читается, только если карта не открылась', () => {
  assert.equal(game.split('loadCity(').length, 2);
  assert.match(game, /if \([^\n]*\)[^\n]*loadCity\(|\{[^{}]*loadCity\(/);
});
test('слой карты с недочитанной текстурой не отдаётся другой', () => assert.match(map, /!q\.refs && q\.done && q\.P === P/));
test('сборка для ПК берёт все файлы программы', () => {
  const list = read('tools/pc/build-pc.sh').match(/tools\/pc\/\{([a-z,]+)\}\.go/)[1].split(',').sort();
  assert.deepEqual(list, fs.readdirSync(new URL('tools/pc/', root)).filter((f) => f.endsWith('.go') && !f.endsWith('_test.go')).map((f) => f.slice(0, -3)).sort());
});
test('номера оболочек ПК и Android совпадают со списком обновления', () => {
  const s = read('tools/build-version.mjs').match(/SHELLS = \{ pc: (\d+), android: (\d+) \}/);
  assert.equal(read('tools/pc/patch.go').match(/patchShell = (\d+)/)[1], s[1]);
  assert.equal(read('tools/android/java/VxCore.java').match(/SHELL = (\d+)/)[1], s[2]);
  assert.equal(read('tools/ios/main.m').match(/kPatchShell = (\d+)/)[1], read('tools/build-version.mjs').match(/const SHELL = (\d+)/)[1]);
});
