// Лаунчер: проверка и загрузка обновлений, выбор сервера, вход/регистрация, запуск игры.
import * as THREE from '../lib/three.module.min.js';
import { VERSION, G } from './state.js';
import { loadSettings, saveSettings, registerAccount, loginAccount, loginLocal, newProfile, saveProfile, lastAccount, getRemember, setRemember, forgetRemember } from './storage.js';
import { $, toast } from './ui.js';
import { initAudio, sfx, menuMusic } from './audio.js';
import { openSettings } from './settings.js';
import { makeHuman, animateHuman, SKINS } from './models.js';
import { startGame } from './game.js';
import { httpOf, statusOf, pingOnce, addPing } from './ping.js';
import { loadAssets, loadPreview } from './assets.js';
import { relayProbe } from './relay.js';
import { Net } from './net.js';
import { checkLatest, needsUpdate, canUpdateHere, showUpdate, isNative, booted } from './updater.js';
import { initLauncher, runChecks, resetChecks, canPlay, runUpdate, pollUpdate, step } from './launcher.js';
import { offerNotificationPermission } from './notifications.js';
import { loadGtaSound } from './gtasound.js';
import { afterCrash, lowerGraphics } from './crash.js';
import { explain, kindOf } from './errors.js';
import { isWinter, isNewYear } from './winter.js';
import { syncAppIcon } from './appicon.js';
import { isLite, watchLite } from './lite.js';
import { LOST_TEXT, rememberLost, peekLost, forgetLost, openLost, setLost, closeLost, setBackPos } from './connlost.js';

const settings = loadSettings();
G.settings = settings;
const leaveNote = (text) => { try { sessionStorage.setItem('vx_lobby_notice', text); } catch {} };
if (window.vxCrash) { // оболочка сообщила, что страница игры была закрыта системой
  const r = afterCrash(window.vxCrash, settings);
  if (r.changed) saveSettings(settings);
  leaveNote(r.text);
}
const CACHE_PREFIX = 'crp-v';
const INSTALLED_KEY = 'crp_installed_version';

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
  if (id === 'menu' || id === 'auth') watchLite(() => ['menu', 'auth'].some((i) => $(i).classList.contains('active')));
}
// ================= ОФОРМЛЕНИЕ ЛАУНЧЕРА =================
// вырез экрана (Android передаёт размеры из MainActivity) — на случай, если WebView не отдаёт env(safe-area-inset-*)
function applyCutout() {
  try {
    const c = JSON.parse(localStorage.getItem('vx_cut') || 'null');
    if (c) for (const k of ['l', 'r', 't', 'b']) document.documentElement.style.setProperty('--cut-' + k, (c[k] || 0) + 'px');
  } catch {}
}
window.vxSetCutout = (c) => { localStorage.setItem('vx_cut', JSON.stringify(c)); applyCutout(); };
applyCutout();

// зимой вместо искр падает снег, к Новому году — другой фон и гирлянда
function dressLauncher() {
  const h = document.documentElement.classList; h.toggle('winter', isWinter()); h.toggle('ny', isNewYear()); syncAppIcon(settings); if (!isNewYear() || document.querySelector('.vx-garland')) return;
  const n = 26, y = (x) => 5 + 13 * Math.abs(Math.sin(x * Math.PI * 5)), hue = ['#ff4757', '#ffc53d', '#3ddc84', '#4aa8ff', '#ff7ad9'];
  let wire = 'M0 5'; for (let i = 1; i <= 100; i++) wire += `L${i * 10} ${y(i / 100).toFixed(1)}`;
  const html = `<svg viewBox="0 0 1000 24" preserveAspectRatio="none"><path d="${wire}"/></svg>${Array.from({ length: n }, (_, i) => { const x = (i + 0.5) / n; return `<i style="left:${(x * 100).toFixed(1)}%;top:${y(x).toFixed(1)}px;--c:${hue[i % 5]};animation-delay:${-(i % 5) * 0.45}s"></i>`; }).join('')}`;
  for (const id of ['boot', 'menu', 'auth']) { const e = document.createElement('div'); e.className = 'vx-garland'; e.innerHTML = html; $(id)?.querySelector('.vx-bg')?.after(e); }
}
dressLauncher();

// летящие «искры» на фоне (только CSS-анимации transform/opacity — дёшево для GPU)
function initEmbers() {
  document.querySelectorAll('.vx-embers').forEach((box) => {
    if (box.childElementCount) return;
    for (let i = 0; i < (isWinter() ? 40 : 16); i++) {
      const e = document.createElement('i');
      const st = e.style;
      st.setProperty('--x', (Math.random() * 100).toFixed(1) + '%');
      st.setProperty('--s', (1.5 + Math.random() * 2.5).toFixed(1) + 'px');
      st.setProperty('--d', (9 + Math.random() * 10).toFixed(1) + 's');
      st.setProperty('--dl', (-Math.random() * 18).toFixed(1) + 's');
      st.setProperty('--dx', ((Math.random() - 0.5) * 160).toFixed(0) + 'px');
      st.setProperty('--o', (0.35 + Math.random() * 0.55).toFixed(2));
      box.appendChild(e);
    }
  });
}
initEmbers();

// проценты загрузки рядом с полосой + советы на экране загрузки
const BOOT_TIPS = [
  'Начните с мэрии — там пособие и первые работы.',
  'Сдайте на права в автошколе, прежде чем покупать машину.',
  'Красная кнопка ☰ в игре — меню: настройки, задания дня, выход.',
  'Отыгрывайте роль: /me — действие, /do — описание, /try — попытка.',
  'Вызовите игрока на дуэль у арены или командой /duel [id].',
  'Ежедневные задания и бонус за вход приносят деньги и опыт.',
  'Инвентарь не резиновый: лишнее уберите в багажник своей машины или в шкаф дома.',
  'Вопрос администрации — команда /report.',
];
function initBootUi() {
  const bar = $('boot-bar'), pct = $('boot-pct');
  new MutationObserver(() => { pct.textContent = Math.round(parseFloat(bar.style.width) || 0) + '%'; }).observe(bar, { attributes: true, attributeFilter: ['style'] });
  const tip = $('boot-tip');
  let k = Math.floor(Math.random() * BOOT_TIPS.length);
  const next = () => { tip.innerHTML = '<b>Совет</b>'; tip.append(BOOT_TIPS[k++ % BOOT_TIPS.length]); };
  next();
  setInterval(() => { if ($('boot').classList.contains('active')) next(); }, 5000);
}
initBootUi();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fetchTimeout = (url, options = {}, timeoutMs = 15000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
};
const fmtSize = (b) => (b > 1048576 ? (b / 1048576).toFixed(1) + ' МБ' : Math.round(b / 1024) + ' КБ');

// ================= ОБНОВЛЕНИЯ =================
async function checkUpdates(manual = false) {
  const status = $('boot-status'), bar = $('boot-bar'), sub = $('boot-sub');
  const installed = localStorage.getItem(INSTALLED_KEY);
  $('boot-ver').textContent = `Клиент v${installed || VERSION}`;
  status.textContent = 'Проверка обновлений...';
  bar.style.width = '5%';
  let remote = null;
  try {
    const r = await fetchTimeout('version.json?t=' + Date.now(), { cache: 'no-store' }, 10000);
    if (r.ok) remote = await r.json();
  } catch { /* оффлайн */ }
  if (!remote) {
    status.textContent = installed ? `Нет сети — запуск установленной версии v${installed}` : 'Нет соединения. Запуск без кэша.';
    bar.style.width = '100%';
    await sleep(700);
    return installed || VERSION;
  }
  if (remote.notes?.length) localStorage.setItem('crp_notes', JSON.stringify(remote.notes));
  // в нативной оболочке (app://) Cache API недоступен — файлы и так внутри приложения
  const hasCache = 'caches' in window && 'serviceWorker' in navigator && location.protocol.startsWith('http') && !window.vxPC && !window.vxPatch;
  const cacheName = CACHE_PREFIX + remote.version;
  const cached = hasCache && (await caches.has(cacheName));
  if (installed === remote.version && cached) {
    // кэш может оказаться неполным, если прошлая загрузка прервалась: проверяем, что все файлы манифеста на месте
    const c = await caches.open(cacheName);
    let missing = 0;
    for (const f of remote.files) { if (!(await c.match(f.path, { ignoreSearch: true }))) missing++; }
    if (!missing) {
      for (const k of await caches.keys()) if (k.startsWith(CACHE_PREFIX) && k !== cacheName) await caches.delete(k);
      status.textContent = `Установлена последняя версия v${remote.version}`;
      bar.style.width = '100%';
      await sleep(manual ? 900 : 400);
      return remote.version;
    }
    status.textContent = `Не хватает файлов: ${missing} — докачиваем…`;
  }
  if (!hasCache) {
    status.textContent = 'Загрузка ресурсов...';
    bar.style.width = '100%';
    await sleep(400);
    return remote.version;
  }
  // загрузка файлов обновления с прогрессом
  const total = remote.files.reduce((s, f) => s + f.size, 0);
  status.textContent = installed ? `Найдено обновление v${installed} → v${remote.version}` : `Установка игры v${remote.version}`;
  const cache = await caches.open(cacheName);
  let done = 0;
  let failedFiles = 0;
  // файлы, которые не изменились с прошлой версии, берём из старого кэша, а не из сети
  let known = {};
  try { known = JSON.parse(localStorage.getItem('crp_hashes')) || {}; } catch { /* первая установка */ }
  const oldCache = installed && (await caches.has(CACHE_PREFIX + installed)) ? await caches.open(CACHE_PREFIX + installed) : null; // пригодится и неполный кэш той же версии
  // 4 файла одновременно: каждая загрузка ограничена по времени, чтобы сеть не зависала бесконечно.
  const queue = [...remote.files];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const f = queue.shift();
      try {
        const same = oldCache && f.hash && known[f.path] === f.hash && (await oldCache.match(f.path));
        const res = same || await fetchTimeout(f.path + '?v=' + remote.version, { cache: 'no-store' }, 25000);
        if (!res.ok) throw new Error('HTTP ' + res.status);
        await cache.put(f.path, res);
      } catch {
        failedFiles++;
      }
      done += Number(f.size) || 0;
      sub.textContent = `${f.path} · ${fmtSize(done)} / ${fmtSize(total)}`;
      bar.style.width = (total > 0 ? 5 + (done / total) * 95 : 100).toFixed(1) + '%';
    }
  }));
  if (failedFiles) {
    status.textContent = `Не удалось загрузить файлов: ${failedFiles}. Повторим при следующем запуске.`;
    sub.textContent = installed ? `Оставлена установленная версия v${installed}` : 'Установка не завершена — проверьте соединение.';
    // Не объявляем неполный кэш установленной версией и не удаляем рабочий старый кэш.
    return installed || VERSION;
  }
  sub.textContent = `Загружено ${fmtSize(total)}`;
  // удалить старые версии только после успешной загрузки всех ресурсов
  for (const k of await caches.keys()) if (k.startsWith(CACHE_PREFIX) && k !== cacheName) await caches.delete(k);
  const wasInstalled = !!installed;
  localStorage.setItem(INSTALLED_KEY, remote.version);
  localStorage.setItem('crp_hashes', JSON.stringify(Object.fromEntries(remote.files.map((f) => [f.path, f.hash]))));
  localStorage.setItem('crp_notes', JSON.stringify(remote.notes || []));
  if (wasInstalled && installed !== remote.version) {
    status.textContent = 'Обновление установлено. Перезапуск...';
    await sleep(900);
    location.reload();
    await sleep(10000);
  }
  status.textContent = 'Готово';
  return remote.version;
}

async function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:' || window.vxPC) return;
  if (window.vxPatch) { // файлы отдаёт оболочка: кэш прежней версии приложения только мешал бы обновлению
    try {
      for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
      for (const k of await caches.keys()) if (k.startsWith(CACHE_PREFIX)) await caches.delete(k);
    } catch (e) { console.warn('SW', e); }
    return;
  }
  try { await navigator.serviceWorker.register('sw.js'); } catch (e) { console.warn('SW', e); }
}

// ================= СЕРВЕРЫ =================
const servers = [];
let selected = 0;
let userPicked = false;

async function probe(url) {
  if (url.startsWith('relay:')) return relayProbe(url.slice(6));
  // url вида ws(s)://host:port → http(s)://host:port/status
  const http = statusOf(url);
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 2500);
    const r = await fetch(http, { signal: ctl.signal, cache: 'no-store' });
    const j = await r.json();
    return { ok: true, online: j.online, max: j.max, name: j.name, ru: j.ru ? 1 : 0 };
  } catch { return { ok: false }; }
}

// пинг меряем отдельно, когда соединение уже открыто; дальше число обновляется само, пока открыт лаунчер
async function measure(s, n = 1) {
  if (!s.url || s.url.startsWith('relay:') || s.measuring) return; s.measuring = true;
  try { for (let i = 0; i < n && servers.includes(s); i++) { addPing(s, await pingOnce(statusOf(s.url))); showPing(s); } } catch { /* сервер не ответил: остаётся прежнее число */ } finally { s.measuring = false; }
}
setInterval(() => { if (!document.hidden && $('menu').classList.contains('active')) for (const s of servers) if (s.ok && !s.pending && !s.waking) measure(s); }, 4000);
const pingHtml = (s) => { const k = s.ping == null ? 0 : s.ping < 80 ? 4 : s.ping < 150 ? 3 : s.ping < 300 ? 2 : 1; return `<div class="srv-ping ${k === 2 ? 'mid' : k === 1 ? 'bad' : ''}"><em>${s.ping ?? '…'} мс</em>${[4, 6, 8, 10].map((h, i) => `<b style="height:${h}px" class="${i < k ? 'on' : ''}"></b>`).join('')}</div>`; };
function showPing(s) { const e = [...$('server-list').children].find((x) => x.dataset.id === s.id)?.querySelector('.srv-ping'); if (e) e.outerHTML = pingHtml(s); }

async function buildServers() {
  servers.length = 0;
  servers.push({ id: 'offline', name: 'Vexorium · Оффлайн', desc: 'Одиночная игра · город с ботами-жителями', color: '#ffd43b', url: null, online: null, ping: 0, ok: true });
  // если игра открыта с нашего же сервера (node server) — он появится автоматически
  if (location.protocol.startsWith('http')) {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    servers.push({ id: 'host', name: 'Vexorium · Онлайн', desc: location.host, color: '#ff6b6b', url, pending: true });
  }
  // публичные серверы из servers.json (приходит вместе с обновлениями)
  // список официальных серверов: из обновления и с GitHub (появляется у всех без переустановки)
  const loadServerList = async (url) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 5000);
    try { const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); return r.ok ? await r.json() : []; }
    catch { return []; }
    finally { clearTimeout(timer); }
  };
  // Сначала локальный список с того же хоста, что и игра; GitHub — только резерв.
  let remoteServers = await loadServerList('servers.json?t=' + Date.now());
  if (!Array.isArray(remoteServers) || !remoteServers.length) {
    remoteServers = await loadServerList('https://vexorium-eu.onrender.com/servers.json?t=' + Date.now());
  }
  if (!Array.isArray(remoteServers) || !remoteServers.length) {
    remoteServers = await loadServerList('https://raw.githubusercontent.com/tyronik2x2v2-stack/Vexorium/main/www/servers.json?t=' + Date.now());
  }
  const lists = [Array.isArray(remoteServers) ? remoteServers : []];
  let pi = 0;
  for (const x of lists.flat()) {
    if (x?.url && !servers.some((s) => s.url === x.url)) servers.splice(pi, 0, { id: 'pub' + pi, name: x.name || 'Vexorium · Онлайн', desc: x.desc || x.url, color: x.color || '#ff6b6b', url: x.url, pending: true }), pi++;
  }
  if (settings.serverUrl && !servers.some((s) => s.url === settings.serverUrl)) servers.push({ id: 'custom', name: 'Мой сервер', desc: settings.serverUrl, color: '#4dabf7', url: settings.serverUrl, pending: true });
  renderServers();
  await Promise.all(servers.filter((s) => s.pending).map(async (s) => {
    const r = await probe(s.url);
    s.pending = false;
    s.ok = r.ok;
    if (r.ok) { s.online = r.online; s.max = r.max; s.ping = r.ping; if (r.name) s.name = r.name; s.ru = r.ru || 0; measure(s, 4); }
    else if (isAccountServer(s) && s.id !== 'host') wakeServer(s); // бесплатный сервер спит — будим и даём зайти
    prune();
    renderServers();
  }));
  prune();
  if (userPicked) { renderServers(); return; }
  const lastSrv = localStorage.getItem('crp_last_server');
  const idx = servers.findIndex((s) => s.id === lastSrv && s.ok);
  const def = ['pub0', 'host', 'shared', 'offline'].map((id) => servers.findIndex((s) => s.id === id && s.ok)).find((i) => i >= 0);
  selected = idx >= 0 ? idx : def ?? 0;
  renderServers();
}

// убрать лишнее из списка, не сбивая выбранный сервер
// бесплатный хостинг засыпает без игроков: первый запрос будит его (до минуты)
function wakeServer(s) {
  s.ok = true; s.waking = true;
  const t0 = Date.now();
  const retry = async () => {
    if (!servers.includes(s) || !s.waking) return;
    const r = await probe(s.url);
    if (r.ok) { s.waking = false; s.online = r.online; s.max = r.max; s.ping = r.ping; if (r.name) s.name = r.name; s.ru = r.ru || 0; renderServers(); measure(s, 4); return; }
    if (Date.now() - t0 < 120000) setTimeout(retry, 4000);
  };
  setTimeout(retry, 3000);
}

function prune() {
  const selId = servers[selected]?.id;
  const drop = (s) => s && servers.splice(servers.indexOf(s), 1);
  // недоступный «хост» — это просто статический хостинг
  const host = servers.find((s) => s.id === 'host');
  if (host && !host.pending && !host.ok) drop(host);
  // есть сервер с аккаунтами — резервный «общий без аккаунтов» не нужен: всё хранится на сервере
  if (servers.some((s) => s.ok && isAccountServer(s))) drop(servers.find((s) => s.id === 'shared'));
  const i = servers.findIndex((s) => s.id === selId);
  selected = i >= 0 ? i : 0;
}

function srvTags(s) {
  if (s.id === 'offline') return ['Одиночная', 'Боты'];
  if (s.id === 'shared') return ['Без аккаунта', 'Общий город'];
  if (isAccountServer(s)) return ['Аккаунты', 'Админка', 'Фракции'];
  return [];
}

function renderServers() {
  const list = $('server-list');
  const first = !list.childElementCount;
  list.innerHTML = '';
  let total = 0, any = false;
  servers.forEach((s, i) => {
    if (s.add) return;
    if (s.ok && !s.waking && s.online != null) { total += s.online; any = true; }
    const d = document.createElement('div');
    d.className = 'srv' + (i === selected ? ' sel' : '') + (!s.pending && !s.ok ? ' off' : '');
    d.style.setProperty('--c', s.color); d.dataset.id = s.id;
    let info;
    if (s.pending) info = '<span class="st-wait">проверка</span>';
    else if (s.waking) info = '<span class="st-wait">запускается…</span>';
    else if (!s.ok) info = '<span class="st-off">недоступен</span>';
    else if (s.online == null) info = '<div class="srv-online">∞</div><span class="st-bots">боты-жители</span>';
    else {
      const load = s.max ? Math.min(100, Math.max(3, (s.online / s.max) * 100)) : 0;
      info = `<div class="srv-online"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg>${s.online}<small>/${s.max}</small></div>`
        + `<div class="srv-load"><i style="width:${load.toFixed(0)}%"></i></div>`
        + pingHtml(s);
    }
    const tags = srvTags(s);
    d.innerHTML = `<div class="srv-ico"><i class="srv-chk"></i></div><div class="srv-main"><div class="srv-name"></div><div class="srv-desc"></div>${tags.length ? `<div class="srv-tags">${tags.map((t, k) => `<span class="${k === 0 && isAccountServer(s) ? 'hot' : ''}">${t}</span>`).join('')}</div>` : ''}</div><div class="srv-info">${info}</div>`;
    d.querySelector('.srv-ico').prepend(s.id === 'offline' ? '1P' : s.id === 'shared' ? 'ALL' : String(servers.filter((x) => isAccountServer(x)).indexOf(s) + 1 || '#'));
    d.querySelector('.srv-name').textContent = s.name;
    d.querySelector('.srv-desc').textContent = s.desc;
    d.onclick = () => { sfx.click(); if (session && session.server !== s.id) { switchServer(i); return; } selected = i; userPicked = true; renderServers(); };
    if (!first) d.style.animation = 'none';
    list.appendChild(d);
  });
  $('online-total').textContent = any ? total : '—';
  const sel = servers[selected];
  $('play-sub').textContent = sel && !sel.add ? sel.name : '';
  renderAuthServers();
}

// те же серверы в окне входа: аккаунт у каждого сервера свой
function renderAuthServers() {
  const box = $('auth-srv');
  box.innerHTML = '';
  servers.forEach((s, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = i === selected ? 'on' : '';
    b.textContent = s.name.replace(/^Vexorium · /, '') + (s.pending ? ' …' : !s.ok ? ' (недоступен)' : '');
    b.onclick = () => { sfx.click(); selected = i; userPicked = true; renderServers(); fillAuth(); };
    box.appendChild(b);
  });
  const s = servers[selected];
  $('auth-server').textContent = s ? 'Сервер: ' + s.name : 'Поиск серверов...';
}

// Ввод адреса онлайн-сервера: host[:port] или ws(s)://host/ws
function addServer() {
  let v = prompt('Адрес онлайн-сервера (например: my-server.onrender.com или 192.168.1.5:3000)', settings.serverUrl || '');
  if (v == null) return;
  v = v.trim();
  if (!v) { settings.serverUrl = ''; saveSettings(settings); buildServers(); return; }
  if (!/^wss?:\/\//.test(v)) {
    const local = /^(localhost|\d+\.\d+\.\d+\.\d+)(:|$)/.test(v);
    v = (local ? 'ws://' : 'wss://') + v.replace(/^https?:\/\//, '').replace(/\/+$/, '') + '/ws';
  }
  settings.serverUrl = v;
  saveSettings(settings);
  userPicked = false;
  localStorage.setItem('crp_last_server', 'custom');
  toast('Сервер добавлен: ' + v);
  buildServers();
}

function renderNews() {
  let notes = [];
  try { notes = JSON.parse(localStorage.getItem('crp_notes') || '[]'); } catch {}
  if (!notes.length) notes = ['Первый релиз мобильной RP-игры'];
  const ver = localStorage.getItem(INSTALLED_KEY) || VERSION;
  $('news-card').innerHTML = `<div class="news-head"><h3>Что нового</h3><span class="ver">v${ver}</span><button class="news-x" aria-label="Закрыть">✕</button></div><ul class="news-list">${notes.map(() => '<li></li>').join('')}</ul>
    <div class="news-tip"><b>Совет:</b> начните с мэрии — получите пособие, устройтесь носильщиком на вокзале, сдайте на права и купите первую машину.</div>`;
  $('news-card').querySelectorAll('li').forEach((li, i) => (li.textContent = notes[i]));
  $('news-card').querySelector('.news-x').onclick = () => { sfx.click(); toggleNews(false); };
}

function toggleNews(on) {
  $('menu').classList.toggle('news-open', on);
  $('news-card').scrollTop = 0;
}

function renderAcc() {
  const last = session;
  const el = $('menu-acc');
  el.innerHTML = '<div class="av"></div><div><b></b><span></span></div>';
  const ini = last ? last.name.split('_').map((p) => p[0] || '').join('').slice(0, 2).toUpperCase() : '?';
  el.querySelector('.av').textContent = ini;
  el.querySelector('b').textContent = last ? last.name : 'Новый игрок';
  el.querySelector('span').textContent = last ? 'Вход выполнен ✓' : 'Войдите в аккаунт';
  el.querySelector('span').classList.toggle('ok', !!last);
  if (last) {
    const b = document.createElement('button');
    b.className = 'acc-out';
    b.textContent = 'Выйти';
    b.title = 'Выйти из аккаунта на этом устройстве';
    b.onclick = (e) => { e.stopPropagation(); sfx.click(); forgetRemember(); setSession(null); openAuth(); toast('Вы вышли из аккаунта на этом устройстве'); };
    el.appendChild(b);
  }
}

// ================= ВХОД / РЕГИСТРАЦИЯ =================
let skinIdx = 0;
let preview = null;

function startPreview() {
  const canvas = $('skin-canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#554466', 1.6));
  const d = new THREE.DirectionalLight('#ffe0c0', 2.2); d.position.set(2, 3, 4); scene.add(d);
  const rim = new THREE.DirectionalLight('#ff3045', 1.6); rim.position.set(-3, 2, -3); scene.add(rim);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  cam.position.set(0, 1.25, 5.4); cam.lookAt(0, 0.95, 0);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 32), new THREE.MeshBasicMaterial({ color: '#ff3045', transparent: true, opacity: 0.22 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  let human = null, ready = false;
  const setSkin = (i) => {
    $('skin-name').textContent = SKINS[i].name;
    if (!ready) return;
    if (human) scene.remove(human.group);
    human = makeHuman(i);
    scene.add(human.group);
  };
  setSkin(skinIdx);
  let t = 0, alive = true, last = performance.now();
  // до первого обновления файлов GTA ещё нет: вместо персонажа — подсказка
  loadPreview(SKINS.filter((s) => s.start).map((s) => s.model)).then(() => { ready = true; if (alive) { $('skin-wait').classList.add('hidden'); setSkin(skinIdx); } }).catch((e) => { console.warn('Скин не показан:', e); if (alive) $('skin-wait').classList.remove('hidden'); });
  const loop = () => {
    if (!alive) return;
    requestAnimationFrame(loop);
    const w = canvas.clientWidth, h = canvas.clientHeight, now = performance.now(), ms = now - last;
    if (!w || !h || ms < (isLite() ? 30 : 4)) return; // вкладка «Вход» открыта — персонажа не видно и рисовать его незачем
    const dt = Math.min(0.05, ms / 1000); last = now; t += dt;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    if (human) human.group.rotation.y = Math.sin(t * 0.5) * 0.6;
    if (human) animateHuman(human, dt, t, 0, SKINS[skinIdx].start ? 'beg' : 'idle');
    renderer.render(scene, cam);
  };
  loop();
  preview = { setSkin, stop: () => { alive = false; renderer.dispose(); renderer.forceContextLoss(); } };
}

// сетевой сервер (не оффлайн-режим): в него не пускаем устаревшее приложение
const isOnlineServer = (s) => !!s.url;

// Кто вошёл: { server, name, token? }. Живёт до закрытия приложения, чтобы после обновления не входить заново.
const SES_KEY = 'vx_session';
let session = null;
try { session = JSON.parse(sessionStorage.getItem(SES_KEY) || 'null'); } catch {}
function setSession(v) {
  session = v;
  try { if (v) sessionStorage.setItem(SES_KEY, JSON.stringify(v)); else sessionStorage.removeItem(SES_KEY); } catch {}
  resetChecks();
}

// вход выполнен — показываем лаунчер и проверяем обновления и файлы
function signedIn(s, name, token = null) {
  setSession({ server: s.id, name, token });
  localStorage.setItem('crp_last_server', s.id);
  localStorage.setItem('crp_last_account', JSON.stringify({ server: s.id, name }));
  closePreview();
  $('login-pass').value = $('reg-pass').value = '';
  openMenu();
}
function closePreview() { preview?.stop(); preview = null; }
function openMenu() {
  show('menu');
  renderAcc();
  renderServers();
  runChecks();
}
function switchServer(i) { selected = i; userPicked = true; renderServers(); openAuth(); }

// без входа в аккаунт дальше лаунчера не пройти
function openAuth(auto = true) {
  step('вход в аккаунт');
  show('auth');
  $('btn-auth-back').classList.toggle('hidden', !session);
  renderAuthServers();
  fillAuth(auto);
}
// подставить последний ник; сохранённый вход выполняется сам
function fillAuth(auto = true) {
  const s = servers[selected], last = lastAccount();
  if (!s) { switchTab(last ? 'login' : 'reg'); return; }
  const rem = getRemember(s.id);
  if (last && last.server === s.id) $('login-name').value = last.name;
  switchTab(last || rem ? 'login' : 'reg');
  if (!rem || !auto) return;
  $('login-name').value = rem.name;
  if (isAccountServer(s)) { if (rem.token) serverAuth(s, 'token', rem.name, '', null, { token: rem.token }); return; }
  const r = loginLocal(s.id, rem.name);
  if (r.ok) signedIn(s, rem.name); else { forgetRemember(s.id); err(r.error); }
}

// кнопка «ИГРАТЬ»: подключаемся под вошедшим аккаунтом
async function play() {
  const s = servers.find((x) => x.id === session?.server);
  if (!s) { toast('Сервер недоступен'); return; }
  if (!isAccountServer(s)) {
    const r = loginLocal(s.id, session.name);
    if (r.ok) launch(r.profile, s); else { setSession(null); openAuth(); err(r.error); }
    return;
  }
  if (isNative()) { await checkLatest(); if (needsUpdate()) { sfx.error(); showUpdate(); return; } }
  const btn = $('btn-play');
  if (btn.disabled) return;
  btn.disabled = true;
  const sub = $('play-sub'), was = sub.textContent;
  sub.textContent = 'Подключаюсь к серверу...';
  const net = newNet(s);
  const r = await net.auth('token', session.name, '', null, { token: session.token });
  btn.disabled = false;
  sub.textContent = was;
  if (r.ok) { launch(r.profile, s, net); return; }
  net.close();
  if (r.update) { showUpdate(r.update, []); return; }
  if (r.relogin) { forgetRemember(s.id); setSession(null); openAuth(); err(r.error); return; }
  sfx.error(); toast(r.error, 5000);
}

const rememberOn = (mode) => $(mode === 'reg' ? 'reg-remember' : 'login-remember').checked;

function switchTab(tab) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('tab-login').classList.toggle('hidden', tab !== 'login');
  $('tab-reg').classList.toggle('hidden', tab !== 'reg');
  $('skin-panel').classList.toggle('hidden', tab !== 'reg');
  $('auth-hero').classList.toggle('hidden', tab === 'reg');
  $('auth-err').textContent = '';
  if (tab === 'reg' && !preview) startPreview();
}

const NAME_RE = /^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/;

async function doRegister() {
  const s = servers[selected];
  if (!s) { err('Ищем серверы, подождите пару секунд'); return; }
  if (!s.ok) { err(s.pending ? 'Проверяем сервер, подождите пару секунд' : 'Этот сервер сейчас недоступен. Выберите другой.'); return; }
  const name = $('reg-name').value.trim();
  const pass = $('reg-pass').value;
  const age = Math.max(18, Math.min(70, Number($('reg-age').value) || 21));
  if (!NAME_RE.test(name)) { err('Ник должен быть в формате Имя_Фамилия латиницей (Ivan_Petrov)'); return; }
  if (pass.length < 4) { err('Пароль должен быть не короче 4 символов'); return; }
  const gender = $('reg-gender').value;
  if (SKINS[skinIdx].gender !== gender) { err('Выберите скин, подходящий по полу'); return; }
  if (isAccountServer(s)) { serverAuth(s, 'reg', name, pass, { gender, skin: skinIdx, age }); return; }
  const r = await registerAccount(s.id, name, pass, newProfile(name, gender, skinIdx, age));
  if (!r.ok) { err(r.error); return; }
  if (rememberOn('reg')) setRemember(s.id, { name }); else forgetRemember(s.id);
  signedIn(s, name);
}

// сервер с аккаунтами: обычный ws-сервер (не общий relay и не оффлайн)
const isAccountServer = (s) => !!s.url && !s.url.startsWith('relay:');
function newNet(s) {
  const net = new Net(s.url);
  net.onForcedExit = ({ message, lost }) => {
    if (lost) {
      // связь пропала: запоминаем, кем и на какой сервер входить снова, и уходим в лобби —
      // там игрока встретит окно «У вас пропало соединение с сервером. Подключаемся к серверу…»
      const at = G.player?.vehicle || G.player;
      rememberLost({
        server: s.id, name: session?.name || net.reauth?.name || '', token: session?.token || net.reauth?.token || '',
        pos: at ? { x: +at.x.toFixed(1), z: +at.z.toFixed(1), map: G.world?.gta ? 'sa' : 'v' } : null,
      });
      try { sessionStorage.removeItem('vx_lobby_notice'); } catch {}
    } else {
      try { sessionStorage.setItem('vx_lobby_notice', message || 'Сетевой сеанс завершён.'); } catch {}
    }
    location.reload();
  };
  return net;
}

// ================= ПРОПАЛО СОЕДИНЕНИЕ =================
// Игрока выкинуло из города в лобби. Поверх лобби — окно «У вас пропало соединение с сервером.
// Подключаемся к серверу…»: игра сама входит заново и возвращает игрока в город.
let reconn = null;
async function reconnectFlow(lost) {
  if (reconn) return;
  const st = { n: 0, stop: false, busy: false, timer: null };
  reconn = st;
  setBackPos(lost.pos); // запомнить, где игрока застал обрыв связи
  const finish = () => { st.stop = true; clearTimeout(st.timer); removeEventListener('online', now); reconn = null; };
  const toLobby = (text) => { forgetLost(); finish(); closeLost(); if (text) toast(text, 5000); openMenu(); };
  const askLogin = (text) => {
    forgetLost(); finish();
    setLost({
      title: 'Нужно войти заново', text: text || 'Не удалось войти автоматически. Введите пароль ещё раз.',
      hint: '', spin: false,
      buttons: [{ text: 'Войти', primary: true, fn: () => { closeLost(); if (lost.name) $('login-name').value = lost.name; openAuth(); } },
        { text: 'Остаться в лобби', ghost: true, fn: () => toLobby() }],
    });
  };
  openLost({ title: 'Нет соединения', text: LOST_TEXT, hint: 'Вы в лобби. Игра подключится сама.', spin: true, buttons: [] });

  const tryOnce = async () => {
    if (st.stop || st.busy) return;
    st.busy = true;
    clearTimeout(st.timer);
    st.n++;
    setLost({ hint: st.n > 1 ? `Попытка №${st.n}. Подключаемся к серверу…` : 'Подключаемся к серверу…' });
    let net = null;
    try {
      if (navigator.onLine === false) throw new Error('На устройстве нет интернета');
      // список серверов строится не сразу после перезагрузки — ждём свой сервер
      let s = servers.find((x) => x.id === lost.server);
      for (let i = 0; !s && i < 24 && !st.stop; i++) { await new Promise((r) => setTimeout(r, 500)); s = servers.find((x) => x.id === lost.server); }
      if (st.stop) return;
      if (!s || !s.url) throw new Error('Сервер не найден в списке');
      if (!lost.token) { askLogin('Чтобы вернуться в игру, нужно ввести пароль ещё раз.'); return; }
      net = newNet(s);
      const r = await net.auth('token', lost.name, '', null, { token: lost.token });
      if (st.stop) { net.close(); return; }
      if (!r.ok) {
        net.close();
        if (r.relogin || r.update || r.authRejected) { askLogin(r.error); return; }
        throw new Error(r.error || 'Сервер не ответил');
      }
      // получилось: вход выполнен, возвращаем игрока в город
      const token = r.token || lost.token;
      setRemember(s.id, { name: lost.name, token });
      selected = Math.max(0, servers.indexOf(s));
      signedIn(s, lost.name, token);
      forgetLost();
      setLost({ title: 'Соединение восстановлено', text: 'Вы снова на связи с сервером. Возвращаемся в игру…', hint: 'Готовим город…', spin: true, buttons: [] });
      // после входа лаунчер заново проверяет файлы игры — ждём, пока он разрешит запуск
      for (let i = 0; i < 44 && !st.stop && !canPlay(); i++) await new Promise((res) => setTimeout(res, 500));
      if (st.stop) { net.close(); return; }
      if (!canPlay()) {
        net.close(); finish(); closeLost();
        toast('Связь вернулась. Нажмите «ИГРАТЬ», чтобы вернуться в город', 6000);
        return;
      }
      setLost({ hint: 'Продолжаем с того места, где связь пропала.' });
      await new Promise((res) => setTimeout(res, 900));
      if (st.stop) { net.close(); return; }
      finish(); closeLost();
      launch(r.profile, s, net);
      return;
    } catch (e) {
      const why = String(e?.message || e || 'Сервер не ответил');
      const long = st.n >= 3;
      setLost({
        title: 'Нет соединения', text: LOST_TEXT,
        hint: `${why}. ${long ? 'Пробуем дальше…' : 'Пробуем снова через несколько секунд.'}`,
        spin: true,
        buttons: long ? [
          { text: 'Попробовать сейчас', primary: true, fn: () => tryOnce() },
          { text: 'Остаться в лобби', ghost: true, fn: () => toLobby('Вы в лобби. Когда связь вернётся — нажмите «ИГРАТЬ»') },
        ] : [],
      });
    } finally { st.busy = false; }
    if (st.stop) return;
    st.timer = setTimeout(tryOnce, Math.min(12000, 1500 * Math.pow(1.7, Math.min(st.n, 5))));
  };
  const now = () => { if (!st.stop) { clearTimeout(st.timer); tryOnce(); } };
  addEventListener('online', now);
  st.timer = setTimeout(tryOnce, 700);
}

async function serverAuth(s, mode, name, pass, data, extra = {}) {
  const btn = mode === 'reg' ? $('btn-reg') : $('btn-login');
  btn.disabled = true;
  $('auth-err').style.color = '#ccc';
  $('auth-err').textContent = mode === 'token' ? `Вход как ${name}...` : 'Подключаемся к серверу…';
  const pendingHint = setTimeout(() => {
    if ($('auth').classList.contains('active')) $('auth-err').textContent = 'Сервер может запускаться после простоя. Не закрывайте игру — соединение ещё проверяется…';
  }, 4500);
  const net = newNet(s);
  const remember = mode !== 'token' && rememberOn(mode);
  // токен нужен всегда: в лаунчере мы не сидим в городе, а подключаемся заново по «ИГРАТЬ»
  const r = await net.auth(mode, name, pass, data, { ...extra, remember: mode !== 'token' });
  net.close();
  clearTimeout(pendingHint);
  btn.disabled = false;
  $('auth-err').style.color = '';
  if (!r.ok) {
    if (r.update) showUpdate(r.update, []);
    if (r.relogin) { forgetRemember(s.id); $('login-pass').value = ''; $('login-pass').focus(); }
    err(r.error);
    return;
  }
  const token = r.token || extra.token;
  if (remember) setRemember(s.id, { name, token });
  else if (mode !== 'token') forgetRemember(s.id);
  if ($('auth').classList.contains('active') && servers[selected] === s) signedIn(s, name, token);
}

async function doLogin() {
  const s = servers[selected];
  if (!s) { err('Ищем серверы, подождите пару секунд'); return; }
  if (!s.ok) { err(s.pending ? 'Проверяем сервер, подождите пару секунд' : 'Этот сервер сейчас недоступен. Выберите другой.'); return; }
  if (isAccountServer(s)) { serverAuth(s, 'login', $('login-name').value.trim(), $('login-pass').value); return; }
  const name = $('login-name').value.trim();
  const r = await loginAccount(s.id, name, $('login-pass').value);
  if (!r.ok) { err(r.error); return; }
  if (rememberOn('login')) setRemember(s.id, { name }); else forgetRemember(s.id);
  signedIn(s, name);
}

async function accountApi(s, path, data) {
  try {
    const u = new URL(s.url);
    u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
    u.pathname = path; u.search = ''; u.hash = '';
    const response = await fetch(u.toString(), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data), cache: 'no-store' });
    const payload = await response.json().catch(() => ({}));
    return { ok: response.ok && payload.ok !== false, message: payload.message || '', error: payload.message || 'Не удалось связаться с сервером.' };
  } catch { return { ok: false, error: 'Не удалось подключиться к серверу. Попробуйте позже.' }; }
}
async function doForgotPassword() {
  const s = servers[selected], name = $('login-name').value.trim();
  if (!isAccountServer(s)) { err('Восстановление доступно для аккаунтов официального сервера.'); return; }
  if (!NAME_RE.test(name)) { err('Сначала укажите ник в поле «Никнейм».'); $('login-name').focus(); return; }
  const button = $('btn-forgot');
  button.disabled = true; $('auth-err').style.color = '#ccc'; $('auth-err').textContent = 'Проверяем возможность отправки письма...';
  const result = await accountApi(s, '/api/auth/forgot', { name });
  button.disabled = false; $('auth-err').style.color = result.ok ? '#65d69a' : '';
  $('auth-err').textContent = result.ok ? result.message : result.error;
  if (!result.ok) sfx.error();
}

function err(t) { $('auth-err').textContent = t; sfx.error(); }

// Игра не открылась: возвращаемся в лаунчер с настоящей причиной, а не остаёмся на экране загрузки
async function launch(profile, server, net = null) {
  try { await enterCity(profile, server, net); } catch (e) {
    console.error('[запуск]', e);
    const k = kindOf(e), name = k === 'memory' || k === 'video' ? lowerGraphics(settings) : null; if (name) saveSettings(settings);
    leaveNote(`Игра не открылась: ${explain(e)}.` + (name ? ` Графика переключена на ${name}.` : ''));
    step('игра не открылась: ' + k); net?.close(); location.reload();
  }
}
async function enterCity(profile, server, net) {
  preview?.stop(); preview = null;
  menuMusic(false);
  show('boot');
  const status = $('boot-status'), bar = $('boot-bar');
  $('boot-sub').textContent = server.name;
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch {}
  try { await screen.orientation?.lock?.('landscape'); } catch {}
  step('игра: загрузка моделей');
  status.textContent = 'Загрузка 3D-моделей и текстур...';
  bar.style.width = '0%';
  await loadAssets((k, url) => {
    bar.style.width = (k * 100).toFixed(1) + '%';
    $('boot-sub').textContent = url.replace(/^assets\//, '');
  }, SKINS[profile.skin]?.model);
  loadGtaSound();
  $('boot-sub').textContent = server.name;
  await startGame({
    profile, server, settings, net,
    saveProfile: (p) => (net ? net.save(p) : saveProfile(server.id, p)),
    openSettings: (apply) => openSettings(settings, apply, { inGame: true, net }),
    onLoad: (t, k) => { step('игра: ' + t); status.textContent = t; bar.style.width = k * 100 + '%'; },
  });
  show('game');
  step('игра: в городе');
}

// ================= СТАРТ =================
async function boot() {
  document.addEventListener('touchstart', initAudio, { once: true });
  document.addEventListener('mousedown', initAudio, { once: true });
  document.addEventListener('keydown', initAudio, { once: true });
  registerSW();
  const ver = await checkUpdates();
  $('menu-ver').textContent = 'Версия ' + ver;
  renderNews();
  booted();
  if (!peekLost()) offerNotificationPermission(); // игрока выкинуло из игры: сначала возвращаем связь, не отвлекаем
  menuMusic(true);
  try {
    const notice = sessionStorage.getItem('vx_lobby_notice');
    if (notice) { sessionStorage.removeItem('vx_lobby_notice'); toast(notice, 9000); }
  } catch {}
  initLauncher();
  const listed = buildServers();
  openAuth(false); // сохранённый вход — когда станет известен список серверов
  // если игрока выкинуло из-за пропавшей связи — встречаем его окном и сразу подключаемся снова
  const lost = peekLost();
  if (lost) { try { sessionStorage.removeItem('vx_lobby_notice'); } catch {} reconnectFlow(lost); }
  // обязательное обновление приложения: проверяем при каждом запуске и потом каждые 5 минут
  // (где оболочка не умеет докачивать файлы — отдельным окном)
  let updateNoticeShown = false;
  const updCheck = async () => {
    await checkLatest(true);
    if (!updateNoticeShown && needsUpdate() && $('game').classList.contains('active') === false) {
      updateNoticeShown = true;
      showUpdate();
    }
  };
  updCheck();
  setInterval(() => { if ($('menu').classList.contains('active')) { pollUpdate(); updCheck(); } }, 300000);
  $('btn-add-srv').onclick = (e) => { e.preventDefault(); sfx.click(); addServer(); };

  $('btn-play').onclick = () => { initAudio(); if (!canPlay()) { runUpdate(); return; } sfx.click(); toggleNews(false); play(); };
  $('btn-settings').onclick = () => { sfx.click(); openSettings(settings, () => buildServers(), { allowWipe: true }); };
  $('btn-about').onclick = (e) => { e.preventDefault(); sfx.click(); $('about-modal').classList.remove('hidden'); };
  $('about-close').onclick = () => $('about-modal').classList.add('hidden');
  $('about-modal').onclick = (e) => { if (e.target === $('about-modal')) $('about-modal').classList.add('hidden'); };
  $('btn-news').onclick = () => { sfx.click(); toggleNews(!$('menu').classList.contains('news-open')); };
  $('news-backdrop').onclick = () => toggleNews(false);
  $('btn-check-upd').onclick = (e) => { e.preventDefault(); sfx.click(); runChecks(); };
  $('btn-install').onclick = (e) => {
    e.preventDefault();
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    toast(ios ? 'Safari → «Поделиться» → «На экран Домой»' : 'Меню браузера → «Установить приложение» / «Добавить на главный экран»', 5000);
  };
  document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => { sfx.click(); switchTab(t.dataset.tab); }));
  $('btn-login').onclick = doLogin;
  $('btn-forgot').onclick = (e) => { e.preventDefault(); doForgotPassword(); };
  const remPref = localStorage.getItem('crp_remember_pref') === '1';
  for (const id of ['login-remember', 'reg-remember']) {
    $(id).checked = remPref;
    $(id).onchange = (e) => { localStorage.setItem('crp_remember_pref', e.target.checked ? '1' : '0'); $('login-remember').checked = $('reg-remember').checked = e.target.checked; sfx.click(); };
  }
  $('btn-reg').onclick = doRegister;
  $('login-pass').onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };
  $('btn-auth-back').onclick = () => { if (!session) return; closePreview(); selected = Math.max(0, servers.findIndex((s) => s.id === session.server)); openMenu(); };
  const genderSeg = () => document.querySelectorAll('#gender-seg button').forEach((b) => b.classList.toggle('on', b.dataset.g === $('reg-gender').value));
  const syncGender = () => { $('reg-gender').value = SKINS[skinIdx].gender; genderSeg(); };
  document.querySelectorAll('#gender-seg button').forEach((b) => (b.onclick = () => { sfx.click(); $('reg-gender').value = b.dataset.g; $('reg-gender').onchange(); }));
  document.querySelectorAll('#auth .eye').forEach((b) => (b.onclick = () => { const i = $(b.dataset.for); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.classList.toggle('on', show); }));
  document.querySelectorAll('#auth [data-goto]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); sfx.click(); switchTab(a.dataset.goto); }));
  $('reg-pass').onkeydown = (e) => { if (e.key === 'Enter') doRegister(); };
  // как на RP-серверах: все начинают «с нуля» — стартовые скины бездомных
  const START = SKINS.filter((x) => x.start).map((x) => x.id);
  const turn = (d) => { skinIdx = START[(START.indexOf(skinIdx) + d + START.length) % START.length]; preview?.setSkin(skinIdx); syncGender(); sfx.click(); };
  $('skin-prev').onclick = () => turn(-1);
  $('skin-next').onclick = () => turn(1);
  $('reg-gender').onchange = () => {
    const g = $('reg-gender').value;
    if (SKINS[skinIdx].gender !== g) { skinIdx = SKINS.find((s) => s.start && s.gender === g).id; preview?.setSkin(skinIdx); }
    genderSeg();
  };
  syncGender();
  // серверы найдены: возвращаемся в аккаунт (после обновления или «Запомнить меня»)
  await listed;
  if (reconn) return; // игрока выкинуло из игры из-за пропавшей связи — сейчас подключаемся заново сами
  if (session && $('menu').classList.contains('active')) return; // игрок уже вошёл сам
  if (session) {
    const i = servers.findIndex((s) => s.id === session.server);
    if (i >= 0) { selected = i; userPicked = true; closePreview(); openMenu(); return; }
    setSession(null);
  }
  if ($('auth').classList.contains('active') && !userPicked && !$('login-pass').value && !$('reg-name').value) fillAuth();
}

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });

boot().catch((e) => {
  console.error(e);
  $('boot-status').textContent = 'Ошибка запуска: ' + e.message;
});
