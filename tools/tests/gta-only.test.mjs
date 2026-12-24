// Только модели и движения GTA SA: прежние не должны вернуться ни файлами, ни запасным вариантом в коде
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { RESIDENTS } from '../../www/js/population.js';
import { packFiles, unpack, withInfo } from '../../www/js/gtafiles.js';
import { OWN, SAME_AS } from '../../www/js/owncars.js';

const root = new URL('../../', import.meta.url), read = (f) => fs.readFileSync(new URL(f, root), 'utf8');
const js = fs.readdirSync(new URL('www/js/', root)).filter((f) => f.endsWith('.js'));

test('в игре нет прежних моделей людей, машин и движений', () => {
  const glb = fs.readdirSync(new URL('www/', root), { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => f.endsWith('.glb') && !/^assets\/gta(sa)?\//.test(f));
  // кроме своих машин из owncars.js
  assert.deepEqual(glb.sort(), [...Object.keys(OWN).filter((m) => !SAME_AS[m]).map((m) => `assets/cars/${m}.glb`), 'assets/city/handprops.glb', 'assets/city/props.glb', 'assets/rig.glb'].sort());
  const rig = fs.readFileSync(new URL('www/assets/rig.glb', root)), J = JSON.parse(rig.subarray(20, 20 + rig.readUInt32LE(12)));
  assert.deepEqual(J.animations.map((a) => a.name), ['TPose']); // только эталонная поза, без движений и моделей
  assert.equal(J.meshes, undefined);
  for (const f of js) assert.doesNotMatch(read('www/js/' + f), /assets\/chars\/|GUN_MODELS|\bA\.clips|fallback: \{/, f);
});
test('свои машины собраны как машины GTA: колёса, двери, битые детали', () => {
  for (const [m, r] of Object.entries(OWN)) {
    if (SAME_AS[m]) { assert.ok(OWN[SAME_AS[m]], m); assert.ok(m.length <= 10, m); continue; } // та же модель, другое покрытие
    assert.ok(m.length <= 10, 'сервер режет номер машины до 10 знаков: ' + m); // server.js: clip(m.v.m, 10)
    const b = fs.readFileSync(new URL(`www/assets/cars/${m}.glb`, root)), J = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))), names = new Set(J.nodes.map((n) => n.name)), top = J.nodes[J.scenes[0].nodes[0]];
    assert.ok(b.length < 3.2e6, `${m}: ${b.length} байт`); assert.equal(top.extras.own, m); assert.equal(r.ride.length, 14, m);
    for (const n of ['body', 'kit', 'shell', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR', 'wheel_FL_spin']) assert.ok(names.has(n), `${m}: нет ${n}`);
    for (const p of ['door_L', 'door_R', 'P_door_L', 'P_door_R', 'P_hood', 'P_bump_F']) if (r.parts !== false) assert.ok(names.has(p), `${m}: нет ${p}`);
    const [wid, , len] = top.extras.dim; assert.ok(Math.abs(len - r.len) < 0.12, `${m}: длина ${len}`); assert.ok(r.wid <= wid + 0.05, `${m}: ширина ${wid}`);
  }
});
test('каждый скин — житель GTA, номера и пол прежние', () => {
  const s = read('www/js/models.js'), list = [...s.slice(s.indexOf('export const SKINS'), s.indexOf('].map(([name, ped')).matchAll(/^ {2}\['[^']+', '([a-z0-9]+)', \d+(.*)\],$/gm)];
  assert.equal(list.length, 56);
  const female = new Set([5, 6, 7, 9, 16, 31, 32, 33, 34, 44, 45, 52, 53, 54]);
  list.forEach(([, ped], i) => { assert.ok(RESIDENTS[ped], ped); assert.equal(RESIDENTS[ped][1], female.has(i) ? 'f' : 'm', `скин ${i}`); });
  assert.deepEqual(list.map((x, i) => [i, x[2]]).filter((x) => /start/.test(x[1])).map((x) => x[0]), [0, 16]); // стартовые номера знает сервер
});
test('страница распаковывает пакеты того же вида, что и приложения', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-')), src = path.join(dir, 'in');
  const files = { 'peds/index.json': '["a"]', 'пусто.txt': '', 'big.bin': Buffer.from(Array.from({ length: 200000 }, (_, i) => (i * i) >> 3 & 255)) };
  for (const [f, d] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), d); }
  execFileSync('node', [new URL('tools/private/packs.mjs', root).pathname, 'pack', src, path.join(dir, 'p.bin')]);
  const u = new Uint8Array(fs.readFileSync(path.join(dir, 'p.bin'))), l = packFiles(u);
  assert.deepEqual(l.map((x) => x[0]).sort(), Object.keys(files).sort());
  for (const [name, at, packed, size] of l) assert.deepEqual(Buffer.from(unpack(u.slice(at, at + packed).buffer, size)), Buffer.from(files[name]), name);
  assert.throws(() => packFiles(u.subarray(0, u.length - 5)), /повреждён/);
  assert.throws(() => packFiles(new TextEncoder().encode('<html>страница ошибки вместо файла</html>')), /повреждён/);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('описание модели меняется, а её данные остаются прежними', () => {
  const b = fs.readFileSync(new URL('www/assets/rig.glb', root)), buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length), n = b.readUInt32LE(12), J = JSON.parse(b.subarray(20, 20 + n));
  const r = Buffer.from(withInfo(buf, { ...J, images: [{ uri: 'blob:http://игра/1' }] })), m = r.readUInt32LE(12);
  assert.equal(r.readUInt32LE(8), r.length); assert.equal(m % 4, 0);
  assert.deepEqual(JSON.parse(r.subarray(20, 20 + m)).images, [{ uri: 'blob:http://игра/1' }]);
  assert.deepEqual(r.subarray(20 + m), b.subarray(20 + n));
});
test('файлы GTA странице передают приложение iPhone и сервер по одному адресу', async () => {
  assert.match(read('www/js/gtafiles.js'), /s \+ 'gtapack\/' \+ p\.id/);
  assert.match(read('tools/ios/main.m'), /hasPrefix:@"\/gtapack\/"/);
  const src = read('server/server.js'), from = src.indexOf('async function sendPack'), body = src.slice(from, src.indexOf('\n}\n', from) + 2);
  // чужой номер не должен превращать сервер в открытый посредник; 404 виден странице с другого адреса
  const send = new Function('readFile', 'join', 'WWW', 'fetch', `return ${body}`)(async () => read('www/assets/private.json'), path.join, 'www', () => { throw new Error('запрос наружу'); });
  for (const id of ['нет', 'map1', '../server.js']) {
    const got = {};
    await send(id, { on() {}, once() {} }, { on() {}, once() {}, writeHead(code, h) { got.code = code; got.h = h; }, end() {} });
    assert.equal(got.code, 404, id); assert.equal(got.h['access-control-allow-origin'], '*');
  }
});
