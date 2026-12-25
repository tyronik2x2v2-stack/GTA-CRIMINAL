// Обновление клиента: лаунчер не верит неполному кэшу, SW не берёт файлы из чужих кэшей.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../../www/js/main.js');
const sw = read('../../www/sw.js');

test('лаунчер: неполный кэш докачивается, а не считается последней версией', () => {
  assert.ok(main.includes('Не хватает файлов'), 'есть проверка полноты кэша');
  assert.ok(main.includes('c.match(f.path, { ignoreSearch: true })'), 'каждый файл манифеста ищется в кэше');
  assert.ok(main.includes('installed && (await caches.has(CACHE_PREFIX + installed))'), 'неполный кэш той же версии переиспользуется');
});

test('SW: файлы берутся только из кэшей игры (crp-v*)', () => {
  assert.ok(sw.includes("startsWith('crp-v')"), 'поиск ограничен своими кэшами');
  assert.ok(!sw.includes('caches.match(path'), 'нет глобального поиска по всем кэшах');
});
