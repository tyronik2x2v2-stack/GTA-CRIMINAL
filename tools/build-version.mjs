// Формирует www/version.json — список файлов для лаунчера (система обновлений).
// Запуск: node tools/build-version.mjs [версия] ["что нового; ещё пункт"]
import { readdirSync, statSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

// Версия оболочки, нужной игре: растёт, когда новой игре мало докачать файлы.
// SHELL — общая: увеличивать вместе с patchShell (tools/pc/patch.go), SHELL (tools/android/java/VxCore.java) и kPatchShell (tools/ios/main.m).
// SHELLS — отдельно для ПК и Android: они заменят себя сами сборкой из последнего релиза, iPhone это не затронет.
const SHELL = 1;
const SHELLS = { pc: 3, android: 3 };

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..', 'www');
const skip = new Set(['version.json', 'sw.js']);
// исходники разработчика: игра их не читает, игрокам не нужны
const dev = /^(?:assets\/cars\/(?:bmw_f90_m5_mobile_24mb\.glb|car-destruction.*\.(?:patch|zip))|assets\/city\/(?:building_japanese|building_nyc|car_black)\.glb)$/;
const prev = (() => { try { return JSON.parse(readFileSync(join(root, 'version.json'), 'utf8')); } catch { return null; } })();
const version = process.argv[2] || prev?.version || '1.0.0';
const notes = process.argv[3] ? process.argv[3].split(';').map((s) => s.trim()).filter(Boolean) : prev?.notes || [];
// версия в коде — до подсчёта контрольных сумм
const statePath = join(root, 'js', 'state.js');
writeFileSync(statePath, readFileSync(statePath, 'utf8').replace(/VERSION = '[^']*'/, `VERSION = '${version}'`));
const files = [];
(function walk(dir) {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    if (st.isDirectory()) { if (!['assets/gtasa', 'assets/gta'].includes(relative(root, p).split('\\').join('/'))) walk(p); } // приватные карта, анимации и машины GTA SA в список обновлений не входит
    else {
      const rel = relative(root, p).split('\\').join('/');
      if (!skip.has(rel) && !dev.test(rel) && !rel.endsWith('LICENSE')) files.push({ path: rel, size: st.size, hash: createHash('sha256').update(readFileSync(p)).digest('hex') });
    }
  }
})(root);
files.sort((a, b) => (a.path === 'index.html' ? -1 : b.path === 'index.html' ? 1 : a.path.localeCompare(b.path)));

writeFileSync(join(root, 'version.json'), JSON.stringify({ version, date: new Date().toISOString().slice(0, 10), notes, shell: SHELL, shells: SHELLS, files }, null, 1));
console.log(`version.json: v${version}, ${files.length} файлов, ${(files.reduce((s, f) => s + f.size, 0) / 1024).toFixed(0)} КБ`);
