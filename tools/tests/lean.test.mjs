// Лёгкий кадр: пропуск спрятанного не портит положения, чёткость не скачет, далёкая машина склеена верно
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const root = new URL('../../www/', import.meta.url), lib = new URL('lib/three.module.min.js', root).href;
const T = await import(lib);
const load = (f, cut = (s) => s) => import('data:text/javascript,' + encodeURIComponent(cut(fs.readFileSync(new URL('js/' + f, root), 'utf8')).replaceAll("'../lib/three.module.min.js'", `'${lib}'`)));
const { Sharpness, carSamples, leanScene, shaderKind, warmShaders } = await load('lean.js');
const { mergeParts, visibleParts } = await load('carfar.js', (s) => s.replace(/^import \{ (A|G|carKey) \} from .*$/gm, 'const $1 = {};'));

test('спрятанное пересчитывается, когда появляется', () => {
  const S = leanScene(new T.Scene()), a = new T.Group(), b = new T.Group(), c = new T.Mesh(); S.add(a); a.add(b); b.add(c); c.matrixAutoUpdate = false; c.position.set(0, 1, 0); c.updateMatrix(); b.visible = false;
  S.updateMatrixWorld(); a.position.set(5, 0, 0); S.updateMatrixWorld(); assert.equal(c.matrixWorld.elements[12], 0, 'пока спрятано — не считаем');
  b.visible = true; S.updateMatrixWorld(); assert.equal(c.matrixWorld.elements[12], 5); assert.equal(c.matrixWorld.elements[13], 1);
  const ref = new T.Scene(), r = new T.Group(); ref.add(r); r.position.set(5, 0, 0); ref.updateMatrixWorld(); assert.deepEqual(a.matrixWorld.elements, r.matrixWorld.elements);
});

test('кости и камера считаются своим способом', () => {
  const S = leanScene(new T.Scene()), cam = new T.PerspectiveCamera(); S.add(cam); cam.position.set(1, 2, 3); S.updateMatrixWorld(); assert.equal(cam.matrixWorldInverse.elements[12], -1);
});

test('чёткость: видеокарта слабая — снижаем, процессор слабый — возвращаем', () => {
  const gpu = new Sharpness(); gpu.reset(1); let n = 0; for (let i = 0; i < 60; i++) if (gpu.step(Math.min(60, 22 / gpu.cur ** 2))) n++;
  assert.ok(gpu.cur < 0.85 && gpu.cur >= 0.55); assert.ok(n < 14, 'не дёргается: ' + n);
  const cpu = new Sharpness(); cpu.reset(1); let blur = 0; for (let i = 0; i < 60; i++) { cpu.step(30); if (cpu.cur < 1) blur++; } assert.ok(blur <= 3, 'мыльных промежутков: ' + blur);
  const fast = new Sharpness(); fast.reset(1); for (let i = 0; i < 20; i++) assert.equal(fast.step(60), 0);
  const low = new Sharpness(); low.reset(0.7, 0.4); for (let i = 0; i < 10; i++) low.step(8 / low.cur); assert.ok(low.cur >= 0.4);
  const nap = new Sharpness(); nap.reset(1); for (let i = 0; i < 9; i++) assert.equal(nap.frame(5000), 0, 'сон вкладки — не низкий FPS');
});

test('склейка: места, цвет, вывернутые детали и спрятанное', () => {
  const root = new T.Group(), red = new T.MeshStandardMaterial({ name: 'Paint' }), g1 = new T.MeshStandardMaterial({ name: 'Glass' }), g2 = g1.clone(), box = new T.BoxGeometry(1, 1, 1);
  const A = new T.Mesh(box, red), B = new T.Mesh(box, red), C = new T.Mesh(box, g1), D = new T.Mesh(box, g2), H = new T.Mesh(box, red); B.position.x = 3; B.scale.x = -1; D.position.z = 2; H.visible = false; root.add(A, B, C, D, H); root.position.set(10, 0, 0); root.updateMatrixWorld(true);
  const l = visibleParts(root); assert.equal(l.length, 4); const m = mergeParts(l, root.matrixWorld.clone().invert()); assert.equal(m.length, 2, 'краска и стекло');
  const p = m[0].geo; assert.equal(p.attributes.position.count, 48); p.computeBoundingBox(); assert.deepEqual([p.boundingBox.min.x, p.boundingBox.max.x], [-0.5, 3.5]);
  // грани смотрят наружу и у вывернутой детали
  const P = p.attributes.position, N = p.attributes.normal, I = p.index, a = new T.Vector3(), b = new T.Vector3(), c = new T.Vector3(), n = new T.Vector3();
  for (let i = 0; i < I.count; i += 3) { a.fromBufferAttribute(P, I.getX(i)); b.fromBufferAttribute(P, I.getX(i + 1)).sub(a); c.fromBufferAttribute(P, I.getX(i + 2)).sub(a); n.fromBufferAttribute(N, I.getX(i)); assert.ok(b.cross(c).dot(n) > 0); }
  root.add(new T.Points()); assert.equal(visibleParts(root), null, 'что склеить нельзя — не трогаем');
});

test('краска кузова: все сочетания готовы заранее, в мире образцов не остаётся', async () => {
  const S = new T.Scene(), car = new T.Group(), geo = new T.BoxGeometry(), paint = new T.MeshPhysicalMaterial({ clearcoat: 1, map: new T.Texture() }); paint.name = 'Paint'; const trim = () => Object.assign(new T.MeshStandardMaterial(), { name: 'Trim' });
  car.add(new T.Mesh(geo, paint), new T.Mesh(geo, trim()), new T.Mesh(geo, trim()), new T.Mesh(geo, new T.MeshStandardMaterial({ transparent: true })));
  const g = carSamples([car, undefined]), kinds = g.children.map((o) => shaderKind(o.geometry, o.material)); assert.equal(new Set(kinds).size, kinds.length); assert.equal(kinds.length, 8 + 2);
  for (const map of [paint.map, null]) for (const clearcoat of [1, 0.6, 0]) for (const iridescence of [0, 1]) assert.ok(kinds.includes(shaderKind(geo, Object.assign(new T.MeshPhysicalMaterial({ clearcoat, iridescence }), { map }))));
  let seen = 0; const R = { info: { programs: [] }, getRenderTarget: () => null, setRenderTarget() {}, compileAsync: async (s) => { seen = s.children.length; } };
  await warmShaders(R, S, null, null, 50, g); assert.equal(seen, 1); assert.equal(S.children.length, 0);
  R.compileAsync = () => { throw new Error('видео'); }; const w = console.warn; console.warn = () => {}; await warmShaders(R, S, null, null, 50, g); console.warn = w; assert.equal(S.children.length, 0, 'и после сбоя');
});

test('картинки оружия, одежды и машин снимаются без остановки игры', () => {
  const src = (f) => fs.readFileSync(new URL('js/' + f, root), 'utf8');
  assert.match(src('gunpics.js'), /getContext\('2d', \{ willReadFrequently: true \}\)/, 'холст в обычной памяти: иначе PNG ждёт всю очередь видеокарты');
  assert.doesNotMatch(src('showroom.js'), /\bgrab\(/, 'только grabSoon'); assert.doesNotMatch(src('inventory.js'), /\bgunPic\(/);
  // мгновенный снимок остаётся лишь запасным путём: вызывается, только когда картинка уже готова
  for (const f of ['store.js', 'hud.js']) for (const l of src(f).split('\n')) if (/\bgunPic\(/.test(l)) assert.match(l, /gunPicReady\(/, f + ': ' + l.trim().slice(0, 90));
});
