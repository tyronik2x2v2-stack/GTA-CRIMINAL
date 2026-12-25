// Регрессия 4.70.0: в world.js имя blockCenter было только реэкспортировано из citygrid.js,
// но не импортировано локально — при построении встроенного города (сервер «Русская зима»)
// игра падала с «Can't find variable: blockCenter». Реэкспорт НЕ создаёт локальную переменную.
// Тест ловит этот класс ошибок во всех файлах клиента и сервера.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

test('все используемые имена импортированы локально (не только реэкспортированы)', () => {
  const problems = [];
  for (const dir of ['../../www/js', '../../server']) {
    for (const f of readdirSync(new URL(dir, import.meta.url)).filter((x) => x.endsWith('.js'))) {
      const src = readFileSync(new URL(`${dir}/${f}`, import.meta.url), 'utf8');
      const imported = new Set();
      for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from/g))
        for (const n of m[1].split(',').map((x) => x.trim().split(/\s+as\s+/).pop()).filter(Boolean)) imported.add(n);
      for (const m of src.matchAll(/export\s*\{([^}]+)\}\s*from\s*['"][^'"]+['"]/g)) {
        for (const raw of m[1].split(',')) {
          const name = raw.trim().split(/\s+as\s+/)[0].trim();
          if (!name || imported.has(name)) continue;
          const uses = (src.match(new RegExp('\\b' + name + '\\b', 'g')) || []).length - 1;
          if (uses > 0) problems.push(`${dir}/${f}: ${name} используется ${uses} раз(а), но не импортирован`);
        }
      }
    }
  }
  assert.deepEqual(problems, []);
});
