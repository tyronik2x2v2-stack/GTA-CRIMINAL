// Лаунчер после входа в аккаунт: проверка обновлений → проверка файлов игры → «ОБНОВИТЬ» (если чего-то не хватает) → «ИГРАТЬ».
// Качает и сверяет файлы оболочка приложения (tools/ios/main.m, tools/pc/patch.go, tools/android/java/VxCore.java); готовое второй раз не скачивается.
import { $, dialog, toast } from './ui.js';
import { sfx } from './audio.js';
import { gtaNeed, gtaDownload } from './gtafiles.js';
import { explain } from './errors.js';
import { checkLatest, needsUpdate, canPatch, canUpdateHere, patchSize, startUpdate, setUpdateUi, fmtMb, toShell as post, selfShell, needShell, filesNeed, filesOpen, enterKey, hasMap } from './updater.js';

// отметка для отчёта о вылете: на каком шаге была игра
export const step = (text) => post('step', { text });

let needMap = false, needPatch = false, badMap = 0, blocked = '', busy = false, updating = false, checked = false, failed = '', size = 0, mapSize = 0, pageSize = 0;
let run = 0;
const pill = { acc: 'ok', upd: '', files: '' };

export const canPlay = () => checked && !busy && !blocked && !needMap && !needPatch;

function paint(k = 0, text = '') {
  const b = $('btn-play'), upd = needMap || needPatch, plain = checked && !busy && !upd && !blocked;
  b.classList.toggle('upd', !plain);
  b.classList.toggle('busy', busy || !!blocked);
  b.style.setProperty('--k', busy ? Math.max(0.02, k) : 0);
  b.querySelector('.pl-t > span').textContent = blocked ? 'СТОП' : busy ? (updating ? Math.floor(k * 100) + '%' : 'ПРОВЕРКА') : upd ? (failed ? 'ПОВТОРИТЬ' : 'ОБНОВИТЬ') : 'ИГРАТЬ';
  $('play-sub').classList.toggle('hidden', !plain);
  $('play-upd').classList.toggle('hidden', plain);
  $('play-upd').textContent = blocked || text || (failed ? 'Не получилось: ' + failed
    : badMap ? `Восстановить файлы карты: ${badMap}`
    : needPatch && (!needMap || selfShell()) ? `Новая версия${size ? ' · ' + fmtMb(size) : ''}`
    : needMap ? `Скачать файлы игры · ${fmtMb(mapSize)}` : '');
  $('map-files').classList.toggle('hidden', !(needMap && !badMap && failed && !busy && window.webkit));
  for (const [id, st] of Object.entries(pill)) $('ck-' + id).className = 'ck ' + st;
}

// сверка SHA-256 всех файлов игры и карты — только в приложении, которое это умеет
let checking = null;
async function verify(token, full) {
  if (!window.vxVerify) return null;
  while (checking) await checking; // прежняя проверка ещё идёт: её ответ нельзя принять за ответ новой
  if (token !== run) return null;
  checking = new Promise((done) => {
    window.vxVerifyProgress = (k) => { if (token === run && busy) paint(k, `Проверяю файлы игры: ${Math.floor(k * 100)}%`); };
    window.vxVerifyDone = done;
    post('verify', { full: full ? 1 : 0 });
  });
  try { return await checking; } finally { checking = null; }
}

// full: сверить суммы всех файлов карты — кнопка «Проверить файлы» и вход после сбоя карты.
// На iPhone обычная проверка смотрит, что они на месте. ПК и Android умеют только сверять суммы, а это прочитать 17 тысяч файлов (750 МБ):
// на жёстком диске — минуты при каждом входе в меню. Каждый файл уже сверен при установке, а чего не хватает, оболочка знает и без чтения (filesNeed).
const settled = async () => selfShell() && await hasMap();
const DEEP = 'vx_check_full';
export const askDeepCheck = () => { try { localStorage.setItem(DEEP, '1'); } catch { /* проверит кнопка */ } };
let deep = null; // полная сверка начата и не закончена: меню, открытое ещё раз, ждёт её же; прерванная сменой аккаунта начнётся заново
export function runChecks(full = false) {
  if (updating) return Promise.resolve();
  if (deep?.at === run) return deep.done;
  try { full ||= !!deep || !!localStorage.getItem(DEEP); } catch { /* обычная проверка */ }
  const at = ++run, done = check(at, full);
  deep = full ? { at, done } : null;
  return done;
}
async function check(token, full) {
  busy = true; checked = false; failed = ''; blocked = ''; badMap = 0; needMap = needPatch = false;
  pill.upd = 'wait'; pill.files = '';
  step('проверка обновлений');
  paint(0.03, 'Проверяю обновления...');
  await checkLatest(true);
  needPatch = needsUpdate() && canUpdateHere();
  size = needPatch && canPatch() ? await patchSize() : 0;
  if (token !== run) return;
  pill.upd = needPatch ? 'warn' : 'ok'; pill.files = 'wait';
  step('проверка файлов');
  if (selfShell()) $('map-key').classList.toggle('hidden', !owner || await filesOpen());
  paint(0.05, 'Проверяю файлы игры...');
  if (selfShell()) { await gtaNeed(); mapSize = await filesNeed(); needMap = mapSize > 0; }
  else { pageSize = await gtaNeed().catch(() => 0); mapSize = (window.vxMapSize || 0) + pageSize; needMap = mapSize > 0; }
  const r = !full && await settled() ? null : await verify(token, full);
  if (token !== run) return;
  deep = null;
  if (full) { if (r?.map) askDeepCheck(); else try { localStorage.removeItem(DEEP); } catch { /* ничего */ } } // после восстановления сверяем ещё раз
  if (r?.game) blocked = 'Файлы изменены, переустановите игру';
  if (r && selfShell()) { mapSize = await filesNeed(); if (token !== run) return; needMap = mapSize > 0; } // сверка снимает отметки с испорченных частей
  if (r?.map) { needMap = true; badMap = r.map; }
  pill.files = blocked ? 'bad' : needMap ? 'warn' : 'ok';
  busy = false; checked = true;
  step('меню');
  paint();
  // после обновления версии сразу докачиваем её файлы, второй раз нажимать не нужно
  let auto = false;
  try { auto = !!sessionStorage.getItem('vx_auto'); sessionStorage.removeItem('vx_auto'); } catch { /* ничего */ }
  if (auto && needMap && !needPatch) runUpdate();
}
// другой аккаунт или выход: незаконченная проверка больше не нужна
export function resetChecks() { run++; if (!updating) { busy = false; checked = false; } }

export function runUpdate() {
  if (busy || blocked) return;
  sfx.click();
  busy = updating = true; failed = '';
  const map = needMap && !(needPatch && selfShell()); // ПК и Android: сначала новая версия, в ней свежий список файлов
  step(map ? 'скачивание карты' : 'скачивание обновления');
  if (map) { paint(0, 'Подключаюсь...'); if (pageSize) pullPage(); else post('map', { repair: badMap ? 1 : 0 }); } else { paint(0, 'Проверяю файлы...'); startUpdate(); }
}
// iPhone и браузер: машины, жителей, оружие и движения качает сама страница, карту — приложение
async function pullPage() {
  try { await gtaDownload((k, n, all) => paint(k, k < 1 ? `Скачиваю машины и жителей: ${fmtMb(n)} из ${fmtMb(all)}` : 'Готово')); } catch (e) {
    console.warn('[файлы GTA]', e); stop(explain(e));
    if (e.kind === 'missing') needShell(); // прежнее приложение iPhone не умеет передавать эти файлы странице
    return;
  }
  mapSize -= pageSize; pageSize = 0;
  if (window.vxMapSize || badMap) { paint(0, 'Подключаюсь...'); post('map', { repair: badMap ? 1 : 0 }); } else window.vxMapDone();
}
const stop = (e) => { busy = updating = false; failed = e; step('меню'); paint(); };
setUpdateUi((k, text) => { if (!updating) return; if (k === null) stop(text); else paint(k, text); });
window.vxMapProgress = (k, text) => { if (updating) paint(k, text); };
window.vxMapError = stop;
window.vxMapDone = async () => {
  busy = updating = false;
  const more = needPatch;
  await runChecks();
  if (more && needPatch && !needMap) runUpdate(); // после карты сразу докачиваем новую версию
};

// раз в несколько минут: вышла ли новая версия, пока открыто меню
export async function pollUpdate() {
  if (busy || !checked || blocked) return;
  await checkLatest(true);
  if (busy || needPatch || !needsUpdate() || !canUpdateHere()) return;
  size = canPatch() ? await patchSize() : 0;
  if (busy) return;
  needPatch = true; pill.upd = 'warn'; paint();
}
// Ввод кода игрокам не показываем: владелец открывает его семью нажатиями на номер версии
let owner = false, taps = 0, tapAt = 0;
async function ownerTap() {
  if (!selfShell() || owner) return;
  const now = Date.now(); taps = now - tapAt < 1500 ? taps + 1 : 1; tapAt = now;
  if (taps >= 7) { owner = true; $('map-key').classList.toggle('hidden', await filesOpen()); }
}
async function askKey() {
  if (busy) return;
  const r = await dialog({ title: 'Код доступа', text: 'Открывает карту и машины GTA SA. Вводится один раз, дальше всё качается кнопкой «Обновить».', input: { placeholder: 'Вставьте код' }, ok: 'Готово' });
  if (!r.ok || !r.value?.trim()) return;
  if (await enterKey(r.value)) runChecks(); else toast('Код не подошёл. Скопируйте его целиком.', 4000);
}
export function initLauncher() {
  $('map-files').onclick = (e) => { e.preventDefault(); sfx.click(); post('mapfiles'); };
  $('menu-ver').onclick = ownerTap;
  $('btn-check-files').onclick = (e) => { e.preventDefault(); if (busy) return; sfx.click(); runChecks(true); };
  document.querySelectorAll('.chk-f').forEach((x) => x.classList.toggle('hidden', !window.vxVerify));
  $('map-key').onclick = (e) => { e.preventDefault(); sfx.click(); askKey(); };
}
