// Лаунчер: обычный вход в меню не перечитывает все файлы игры, полная сверка остаётся по кнопке и после сбоя карты (www/js/launcher.js, updater.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = (f) => fs.readFileSync(new URL('../../www/js/' + f, import.meta.url), 'utf8');
const el = () => ({ classList: { toggle() {}, add() {}, remove() {} }, style: { setProperty() {} }, querySelector: () => el(), textContent: '' });
const mem = new Map(), els = {};
Object.assign(globalThis, {
  window: globalThis, vxPost: () => {}, vxVerify: 1, sessionStorage: { getItem: () => null, removeItem() {} },
  localStorage: { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) },
});
const T = globalThis.T = {
  posts: [], need: 0, map: true, bad: 0, $: (id) => (els[id] ??= el()), dialog() {}, toast() {}, sfx: { click() {} }, gtaNeed: async () => 0, gtaDownload() {}, explain: String,
  checkLatest: async () => {}, needsUpdate: () => T.upd, canPatch: () => true, canUpdateHere: () => true, patchSize: async () => 5, startUpdate() {}, setUpdateUi() {}, fmtMb: String,
  selfShell: () => true, needShell() {}, filesNeed: async () => T.need, filesOpen: async () => true, enterKey() {}, hasMap: async () => T.map, upd: false,
  toShell(a, x) { if (a === 'step') return; T.posts.push(a + (x?.full ? ':full' : '')); if (a === 'verify') setTimeout(() => globalThis.vxVerifyDone({ game: 0, map: T.bad })); },
};
const body = src('launcher.js').replace(/^import \{(.+)\} from .+$/gm, (_, l) => `const {${l.replace(/ as /g, ': ')}} = globalThis.T;`);
const { runChecks, resetChecks, canPlay, askDeepCheck } = await import('data:text/javascript,' + encodeURIComponent(body));
const go = async (full) => { T.posts.length = 0; await runChecks(full); return T.posts.join(); };

test('файлы на месте: вход в меню не читает их заново, полная сверка — по кнопке', async () => {
  assert.equal(await go(), ''); assert.ok(canPlay());
  assert.equal(await go(true), 'verify:full'); assert.ok(canPlay());
});
test('вышла новая версия или не хватает файлов: сверка тоже не задерживает кнопку', async () => {
  T.upd = true; assert.equal(await go(), ''); assert.ok(!canPlay()); T.upd = false;
  T.need = 100; assert.equal(await go(), ''); assert.ok(!canPlay()); T.need = 0;
});
test('карты нет на диске или она не открылась: сверка обязательна', async () => {
  T.map = false; assert.equal(await go(), 'verify'); T.map = true;
  askDeepCheck(); T.bad = 3; assert.equal(await go(), 'verify:full'); assert.ok(!canPlay());
  T.bad = 0; assert.equal(await go(), 'verify:full', 'после восстановления сверяем ещё раз'); assert.ok(canPlay());
  assert.equal(await go(), '');
});

test('меню открылось ещё раз посреди полной сверки: сверка не теряется', async () => {
  T.posts.length = 0; T.bad = 1; const first = runChecks(true); await runChecks(); await first;
  assert.equal(T.posts.join(), 'verify:full'); assert.ok(!canPlay(), 'испорченный файл найден');
  T.bad = 0; await go(); T.posts.length = 0;
  const cut = runChecks(true); resetChecks(); T.need = 9; await runChecks(); await cut; // сменили аккаунт: первая сверка сняла отметку, вторая её видит
  assert.ok(T.posts.every((x) => x === 'verify:full')); assert.ok(!canPlay()); T.need = 0;
  T.bad = 0; await go(); assert.ok(canPlay()); assert.equal(await go(), '');
});

const up = src('updater.js'), at = up.indexOf('export async function firstAnswer');
const { firstAnswer } = await import('data:text/javascript,' + encodeURIComponent(up.slice(at, up.indexOf('\n}\n', at) + 3)));
const late = (v, ms) => new Promise((ok) => setTimeout(() => ok(v), ms));
test('версия: главный адрес важнее, но молчащего долго не ждём', async () => {
  assert.equal(await firstAnswer(late('A', 40), late('B', 1), 150), 'A');
  assert.equal(await firstAnswer(late('A', 600), late('B', 1), 60), 'B');
  assert.equal(await firstAnswer(late(null, 5), late('B', 60), 400), 'B');
  assert.equal(await firstAnswer(late('A', 200), late(null, 5), 60), 'A');
  assert.equal(await firstAnswer(late(null, 5), late(null, 9), 60), null);
  assert.equal(await firstAnswer(late('A', 5), null, 60), 'A');
});
