// Обязательные обновления приложения: при каждом запуске (и перед входом на сервер) сверяем версию с GitHub.
// Устаревшее приложение не пускается в сетевую игру (то же проверяет сервер при входе).
// Android — кнопка «Обновить» скачивает APK и сразу открывает установщик;
// iPhone и ПК — докачиваются только изменившиеся файлы, карта и сохранения остаются (оболочка с window.vxPatch);
// если нужна новая оболочка — скачивается сборка целиком (iPhone: в «Файлы», дальше подпись своим сертификатом).
import { VERSION } from './state.js';

const RENDER = 'https://vexorium.onrender.com/';
const RAW = 'https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/';
const RELEASE = 'https://github.com/tyronik2x2v2-stack/Vexorium/releases/latest/download/';
export const UPDATE_CHECK = 'version.json';
export const APK_URL = RELEASE + 'Vexorium.apk';
export const IPA_URL = RELEASE + 'Vexorium.ipa';
export const PC_URL = RELEASE + 'Vexorium-PC.zip';

export const cmpVer = (a, b) => {
  const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return Math.sign(d); }
  return 0;
};

export function platform() {
  if (window.webkit?.messageHandlers?.vx || location.protocol === 'app:') return 'ios';
  if (window.Capacitor?.getPlatform?.() === 'android') return 'android';
  if (window.vxPC) return 'pc';
  return 'web';
}
export const isNative = () => platform() !== 'web';

let latest = null, checkedAt = 0;
export async function checkLatest(force = false) {
  if (!force && latest && Date.now() - checkedAt < 60000) return latest;
  // Нативные сборки (включая ПК) должны сначала читать удалённый манифест, и именно из репозитория:
  // оттуда же качаются файлы, а сервер Render может работать на старой версии и скрыть обновление.
  // Локальный version.json встроен в установленное приложение и всегда может быть устаревшим.
  const sources = isNative()
    ? [RAW + 'www/version.json', RENDER + 'version.json', UPDATE_CHECK]
    : [UPDATE_CHECK, RENDER + 'version.json', RAW + 'www/version.json'];
  for (const url of sources) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store', signal: ctl.signal });
      if (!r.ok) continue;
      const data = await r.json();
      if (data?.version) { latest = data; checkedAt = Date.now(); return latest; }
    } catch { /* пробуем резервный адрес */ }
    finally { clearTimeout(timer); }
  }
  return latest;
}

// нужно ли обновить установленное приложение (браузерная версия обновляется сама)
export const needsUpdate = () => isNative() && !!latest?.version && cmpVer(latest.version, VERSION) > 0;

const $ = (id) => document.getElementById(id);
let busy = false;

// оболочка умеет докачивать файлы и подходит для новой версии
export const canPatch = () => !!window.vxPatch && (latest?.shell || 1) <= window.vxPatch;
// личная сборка с картой: полная сборка с GitHub карты не содержит и заменила бы её
export const hasMap = async () => {
  const c = new AbortController();
  try { const r = await fetch('assets/gtasa/radar.png', { signal: c.signal, cache: 'no-store' }); return r.ok && /image/.test(r.headers.get('content-type') || ''); } catch { return false; } finally { c.abort(); }
};
export async function patchSize() {
  try {
    const have = new Map((await (await fetch(UPDATE_CHECK, { cache: 'no-store' })).json()).files.map((f) => [f.path, f.hash]));
    return latest.files.reduce((s, f) => s + (f.hash && have.get(f.path) === f.hash ? 0 : f.size), 0);
  } catch { return 0; }
}
export function booted() {
  if (!window.vxPatch) return;
  if (window.vxPC) window.vxBooted?.(); else window.webkit?.messageHandlers?.vx?.postMessage({ a: 'booted' });
}
export const fmtMb = (n) => n > 1e6 ? (n / 1e6).toFixed(n > 1e8 ? 0 : 1) + ' МБ' : Math.ceil(n / 1000) + ' КБ';
let ui = null; // кнопка лаунчера показывает ход обновления вместо окна
export const setUpdateUi = (u) => { ui = u; };
window.vxPatchDone = () => {
  ui?.(1, 'Запускаю новую версию...');
  $('upd-fill').style.width = '100%';
  $('upd-status').textContent = 'Готово! Запускаю новую версию...';
  if (window.vxPC) setTimeout(() => location.reload(), 900); // на iPhone перезапускает оболочка
};

export function showUpdate(ver = latest?.version, notes = latest?.notes) {
  const m = $('upd');
  $('upd-ver').textContent = `Новая версия v${ver || '?'} · у вас v${VERSION}`;
  const ul = $('upd-notes');
  ul.innerHTML = '';
  for (const n of (notes || []).slice(0, 6)) { const li = document.createElement('li'); li.textContent = n; ul.appendChild(li); }
  const p = platform();
  $('upd-go').textContent = p === 'ios' ? 'Скачать обновление в «Файлы»' : p === 'android' ? 'Обновить игру' : p === 'pc' ? 'Скачать новую версию' : 'Перезагрузить игру';
  $('upd-hint').textContent = p === 'ios'
    ? 'Файл .ipa сохранится в приложение «Файлы». Подпишите его своим сертификатом и установите поверх — прогресс сохранится.'
    : p === 'android' ? 'Обновление скачается и сразу откроется установщик. Нажмите «Установить» — прогресс сохранится.'
    : p === 'pc' ? 'Скачается архив Vexorium-PC.zip. Распакуйте его поверх старой папки (с заменой) — прогресс сохранится.'
    : '';
  if (canPatch()) {
    $('upd-go').textContent = 'Обновить игру';
    $('upd-hint').textContent = 'Скачается только то, что изменилось. Карта и прогресс останутся.';
    patchSize().then((n) => { if (n && !busy) $('upd-hint').textContent = `Скачается только то, что изменилось: ${fmtMb(n)}. Карта и прогресс останутся.`; });
  }
  if (!busy) { $('upd-status').textContent = ''; $('upd-bar').classList.add('hidden'); $('upd-go').disabled = false; }
  m.classList.remove('hidden');
  $('upd-later').onclick = () => m.classList.add('hidden');
  $('upd-go').onclick = startUpdate;
}

function progress(k) {
  ui?.(k, `Скачиваю обновление: ${Math.round(k * 100)}%`);
  $('upd-bar').classList.remove('hidden');
  $('upd-fill').style.width = Math.round(k * 100) + '%';
  $('upd-status').textContent = `Загрузка обновления... ${Math.round(k * 100)}%`;
}
window.vxUpdateProgress = progress;
window.vxUpdateDone = (msg) => {
  busy = false;
  $('upd-go').disabled = false;
  $('upd-fill').style.width = '100%';
  $('upd-status').textContent = msg || (platform() === 'ios'
    ? 'Готово! Файл сохранён в «Файлы». Подпишите и установите его.'
    : 'Готово! Откроется установщик — нажмите «Установить».');
};
window.vxUpdateError = (e) => {
  ui?.(null, e || 'нет сети');
  busy = false;
  $('upd-go').disabled = false;
  $('upd-status').textContent = 'Ошибка загрузки: ' + (e || 'нет сети') + '. Попробуйте ещё раз.';
};

export async function startUpdate() {
  if (busy) return;
  const p = platform();
  if (p === 'web') { location.reload(); return; }
  if (canPatch()) {
    busy = true;
    $('upd-go').disabled = true;
    progress(0);
    $('upd-status').textContent = 'Проверяю файлы...';
    if (p === 'pc') window.vxPatchStart(); else window.webkit.messageHandlers.vx.postMessage({ a: 'patch' });
    return;
  }
  if (await hasMap()) {
    $('upd-status').textContent = 'Для этой версии нужна новая сборка с картой. Возьмите её там же, где брали игру, и установите поверх — прогресс сохранится.';
    return;
  }
  if (p === 'pc') {
    const url = PC_URL + '?v=' + encodeURIComponent(latest?.version || VERSION);
    window.vxOpen?.(url);
    $('upd-status').textContent = 'Загрузка открыта в браузере. Распакуйте архив с заменой и запустите Vexorium.exe.';
    return;
  }
  busy = true;
  $('upd-go').disabled = true;
  progress(0);
  $('upd-status').textContent = 'Подключение...';
  try {
    if (p === 'android') {
      const cap = window.Capacitor;
      if (cap?.nativePromise) await cap.nativePromise('VxUpdate', 'install', { url: APK_URL });
      else if (cap?.Plugins?.VxUpdate) await cap.Plugins.VxUpdate.install({ url: APK_URL });
      else throw new Error('no plugin');
    } else {
      const h = window.webkit?.messageHandlers?.vx;
      if (!h) throw new Error('no handler');
      h.postMessage({ a: 'download', url: IPA_URL, name: `Vexorium-${latest?.version || 'update'}.ipa` });
    }
  } catch {
    // старая оболочка без нативного загрузчика — открываем файл в системном браузере
    busy = false;
    $('upd-go').disabled = false;
    $('upd-status').textContent = 'Открываю загрузку в браузере...';
    const h = window.webkit?.messageHandlers?.vx;
    if (h) h.postMessage({ a: 'open', url: IPA_URL }); else window.open(p === 'android' ? APK_URL : IPA_URL, '_system');
  }
}
