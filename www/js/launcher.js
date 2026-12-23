// Кнопка лаунчера: «ОБНОВИТЬ», пока не скачаны карта и новая версия, потом «ИГРАТЬ».
// Качает оболочка приложения (tools/ios/main.m, tools/pc/patch.go); готовое второй раз не скачивается.
import { $ } from './ui.js';
import { sfx } from './audio.js';
import { needsUpdate, canPatch, hasMap, patchSize, startUpdate, setUpdateUi, fmtMb } from './updater.js';

const post = (a) => window.webkit?.messageHandlers?.vx?.postMessage({ a });
let needMap = false, needPatch = false, busy = false, failed = '', size = 0;

export const mustUpdate = () => needMap || needPatch;

function paint(k, text) {
  const b = $('btn-play'), on = mustUpdate();
  b.classList.toggle('upd', on);
  b.classList.toggle('busy', busy);
  b.style.setProperty('--k', busy ? Math.max(0.02, k || 0) : 0);
  b.querySelector('.pl-t > span').textContent = busy ? Math.floor((k || 0) * 100) + '%' : on ? (failed ? 'ПОВТОРИТЬ' : 'ОБНОВИТЬ') : 'ИГРАТЬ';
  $('play-sub').classList.toggle('hidden', on);
  $('play-upd').classList.toggle('hidden', !on);
  $('play-upd').textContent = text || (failed ? 'Не получилось: ' + failed : needMap ? `Скачать карту · ${fmtMb(window.vxMapSize)}` : `Новая версия${size ? ' · ' + fmtMb(size) : ''}`);
  $('map-files').classList.toggle('hidden', !(needMap && failed && !busy && window.webkit));
}

// проверить, чего не хватает
export async function refreshPlay() {
  if (busy) return;
  needMap = !!window.vxMapSize && !(await hasMap());
  needPatch = needsUpdate() && canPatch();
  size = needPatch ? await patchSize() : 0;
  if (!mustUpdate()) failed = '';
  if (!busy) paint();
}

export function runUpdate() {
  if (busy) return;
  sfx.click();
  busy = true; failed = '';
  if (needMap) { paint(0, 'Подключаюсь...'); post('map'); } else { paint(0, 'Проверяю файлы...'); startUpdate(); }
}
const stop = (e) => { busy = false; failed = e; paint(); };
setUpdateUi((k, text) => { if (!busy) return; if (k === null) stop(text); else paint(k, text); });
window.vxMapProgress = (k, text) => { if (busy) paint(k, text); };
window.vxMapError = stop;
window.vxMapDone = async () => {
  busy = false; await refreshPlay();
  if (needPatch) runUpdate(); // после карты сразу докачиваем новую версию
};
export function initLauncher() { $('map-files').onclick = (e) => { e.preventDefault(); sfx.click(); post('mapfiles'); }; }
