// Формирует www/version.json — список файлов для лаунчера (система обновлений).
// Запуск: node tools/build-version.mjs [версия] ["что нового; ещё пункт"]
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'www');
const skip = new Set(['version.json', 'sw.js']);
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) { if (relative(root, p).split('\\').join('/') !== 'assets/gtasa') walk(p); } // приватная карта GTA SA в список обновлений не входит
    else {
      const rel = relative(root, p).split('\\').join('/');
      if (!skip.has(rel) && !rel.endsWith('LICENSE')) files.push({ path: rel, size: st.size });
    }
  }
})(root);
files.sort((a, b) => (a.path === 'index.html' ? -1 : b.path === 'index.html' ? 1 : a.path.localeCompare(b.path)));

const prev = (() => { try { return JSON.parse(readFileSync(join(root, 'version.json'), 'utf8')); } catch { return null; } })();
const version = process.argv[2] || prev?.version || '1.0.0';
const notes = process.argv[3] ? process.argv[3].split(';').map((s) => s.trim()).filter(Boolean) : prev?.notes || [];
writeFileSync(join(root, 'version.json'), JSON.stringify({ version, date: new Date().toISOString().slice(0, 10), notes, files }, null, 1));
// синхронизируем версию в коде
const statePath = join(root, 'js', 'state.js');
writeFileSync(statePath, readFileSync(statePath, 'utf8').replace(/VERSION = '[^']*'/, `VERSION = '${version}'`));
console.log(`version.json: v${version}, ${files.length} файлов, ${(files.reduce((s, f) => s + f.size, 0) / 1024).toFixed(0)} КБ`);
