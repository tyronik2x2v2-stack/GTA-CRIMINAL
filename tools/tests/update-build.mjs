// Сборка для проверки обновлений (.github/workflows/update-e2e.yml): те же оболочки, но с тестовым сервером и маленькими файлами.
//   node tools/tests/update-build.mjs <папка>
// Версии: 8.0.0 — установленная; 8.0.1 — обычное обновление; 8.1.0 — сломанное; 8.0.2 — с новой оболочкой (публичная, без ключа).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '../..'), out = path.resolve(process.argv[2]), src = path.join(out, 'src');
const HOST = 'http://127.0.0.1:8123/', key = randomBytes(32).toString('hex');
const run = (c, a, env = {}) => execFileSync(c, a, { cwd: src, stdio: 'inherit', env: { ...process.env, ...env } });
const edit = (f, ...r) => { const p = path.join(src, f); let s = fs.readFileSync(p, 'utf8'); for (const [a, b] of r) { if (!s.includes(a)) throw new Error(`${f}: нет «${a}»`); s = s.replace(a, () => b); } fs.writeFileSync(p, s); };
const w = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, d); };

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(src, { recursive: true });
for (const d of ['www', 'tools', 'package.json', 'capacitor.config.json']) fs.cpSync(path.join(root, d), path.join(src, d), { recursive: true });
for (const d of ['assets/gta', 'assets/gtasa']) fs.rmSync(path.join(src, 'www', d), { recursive: true, force: true });
// Симулируем старую оболочку 1.x и старую схему карты с ручным кодом доступа.
fs.rmSync(path.join(src, 'www/assets/private.json'), { force: true });
edit('tools/build-version.mjs', ['{ pc: 3, android: 4 }', '{ pc: 1, android: 1 }']);
edit('tools/pc/patch.go', ['patchShell = 3', 'patchShell = 1']);
edit('tools/android/java/VxCore.java', ['SHELL = 4', 'SHELL = 1']);

// личные файлы
const pack = (n, files) => { for (const [f, d] of Object.entries(files)) w(path.join(out, 'raw', n, f), d); run('node', ['tools/private/packs.mjs', 'pack', path.join(out, 'raw', n), path.join(out, 'packs', n + '.bin')]); };
fs.mkdirSync(path.join(out, 'packs'), { recursive: true });
const big = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`hd/${i}.bin`, randomBytes(1 << 20)]));
pack('gta1', { 'cars/index.json': '[]', 'anims.json': '{}' });
pack('map1', { ...big, 'radar.png': randomBytes(5000) });
const item = (id, dir) => ({ id, dir, file: path.join(out, 'packs', id + '.bin'), url: `${HOST}packs/${id}.bin` });
const list = (...packs) => { w(path.join(out, 'l.json'), JSON.stringify({ packs })); run('node', ['tools/private/packs.mjs', 'list', key, path.join(out, 'l.json')]); };
const version = (v) => run('node', ['tools/build-version.mjs', v, 'проверка']);

edit('www/js/updater.js', ["const RAW = 'https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/'", `const RAW = '${HOST}'`], ["'https://vexorium-eu.onrender.com/'", `'${HOST}нет/'`]);
w(path.join(src, 'www/servers.json'), '[]');
edit('tools/pc/patch.go', ['https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/', HOST]);
edit('tools/pc/packs.go', ['https: "https://"', 'https: "http://"']);
edit('tools/pc/selfupdate.go', ['https://github.com/tyronik2x2v2-stack/Vexorium/releases/latest/download/', HOST]);
edit('tools/android/java/VxCore.java', ['https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/', HOST], ['SECURE = "https://"', 'SECURE = "http://"']);
edit('tools/android/java/VxShell.java', ['https://github.com/tyronik2x2v2-stack/Vexorium/releases/latest/download/', HOST]);
edit('tools/android/build-apk.sh', ['# постоянный ключ подписи', `grep -q usesCleartext $M || sed -i 's|<application|<application android:usesCleartextTraffic="true"|' $M\n# постоянный ключ подписи`]);

const build = (name, vxkey) => {
  run('bash', ['tools/pc/build-pc.sh'], { WORK: path.join(out, 'wpc'), VXKEY: vxkey });
  fs.copyFileSync(path.join(src, 'download/Vexorium-PC.zip'), path.join(out, name + '.zip'));
  run('bash', ['tools/android/build-apk.sh'], { WORK: process.env.APKWORK, VXKEY: vxkey });
  fs.copyFileSync(path.join(src, 'download/Vexorium.apk'), path.join(out, name + '.apk'));
};
const base = {};
const walk = (d, f) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name), f) : f(path.join(d, e.name)); };
// на «сервере» лежат только отличия: лишний запрос сразу виден как 404
const serve = (v) => walk(path.join(src, 'www'), (f) => { const r = path.relative(path.join(src, 'www'), f); if (r !== 'sw.js' && !(base[r]?.equals(fs.readFileSync(f)))) w(path.join(out, 'serve', v, r), fs.readFileSync(f)); });

list(item('gta1', 'gta')); version('8.0.0');
build('old', ''); w(path.join(out, 'key'), key); // публичная сборка: код доступа вводится в игре
walk(path.join(src, 'www'), (f) => { base[path.relative(path.join(src, 'www'), f)] = fs.readFileSync(f); });
w(path.join(src, 'www/js/новый файл.js'), '// добавлен'); list(item('gta1', 'gta'), item('map1', 'gtasa')); version('8.0.1'); serve('8.0.1');
const main = fs.readFileSync(path.join(src, 'www/js/main.js'));
fs.writeFileSync(path.join(src, 'www/js/main.js'), 'throw new Error("сломано")'); version('8.1.0'); serve('8.1.0');
fs.writeFileSync(path.join(src, 'www/js/main.js'), main);
edit('tools/build-version.mjs', ['{ pc: 1, android: 1 }', '{ pc: 3, android: 4 }']);
edit('tools/pc/patch.go', ['patchShell = 1', 'patchShell = 3']);
edit('tools/android/java/VxCore.java', ['SHELL = 1', 'SHELL = 4']);
version('8.2.0'); serve('8.2.0');
build('new', '');
for (const d of ['src', 'raw', 'wpc', 'l.json']) fs.rmSync(path.join(out, d), { recursive: true, force: true });
