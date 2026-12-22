// Лаунчер: проверка и загрузка обновлений, выбор сервера, вход/регистрация, запуск игры.
import * as THREE from '../lib/three.module.min.js';
import { VERSION, G } from './state.js';
import { loadSettings, saveSettings, registerAccount, loginAccount, loginLocal, newProfile, saveProfile, lastAccount, getRemember, setRemember, forgetRemember, hasRemember } from './storage.js';
import { $, toast } from './ui.js';
import { initAudio, sfx, menuMusic } from './audio.js';
import { openSettings } from './settings.js';
import { makeHuman, animateHuman, SKINS } from './models.js';
import { startGame } from './game.js';
import { loadAssets } from './assets.js';
import { relayProbe } from './relay.js';
import { Net } from './net.js';
import { checkLatest, needsUpdate, showUpdate, isNative } from './updater.js';
import { offerNotificationPermission } from './notifications.js';

const settings = loadSettings();
G.settings = settings;
const CACHE_PREFIX = 'crp-v';
const INSTALLED_KEY = 'crp_installed_version';

function syncViewportHeight() {
  const height = window.visualViewport?.height || window.innerHeight || document.documentElement.clientHeight;
  document.documentElement.style.setProperty('--vx-vh', Math.max(1, height) + 'px');
}

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
}
// ================= ОФОРМЛЕНИЕ ЛАУНЧЕРА =================
// вырез экрана (Android передаёт размеры из MainActivity) — на случай, если WebView не отдаёт env(safe-area-inset-*)
function applyCutout() {
  try {
    const c = JSON.parse(localStorage.getItem('vx_cut') || 'null');
    if (c) for (const k of ['l', 'r', 't', 'b']) document.documentElement.style.setProperty('--cut-' + k, (c[k] || 0) + 'px');
  } catch {}
}
window.vxSetCutout = (c) => { localStorage.setItem('vx_cut', JSON.stringify(c)); applyCutout();
syncViewportHeight();
window.addEventListener('resize', syncViewportHeight, { passive: true });
window.visualViewport?.addEventListener('resize', syncViewportHeight, { passive: true });
window.visualViewport?.addEventListener('scroll', syncViewportHeight, { passive: true }); };
applyCutout();

// летящие «искры» на фоне (только CSS-анимации transform/opacity — дёшево для GPU)
function initEmbers() {
  document.querySelectorAll('.vx-embers').forEach((box) => {
    if (box.childElementCount) return;
    for (let i = 0; i < 16; i++) {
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
  const hasCache = 'caches' in window && 'serviceWorker' in navigator && location.protocol.startsWith('http') && !window.vxPC;
  const cacheName = CACHE_PREFIX + remote.version;
  const cached = hasCache && (await caches.has(cacheName));
  if (installed === remote.version && cached) {
    status.textContent = `Установлена последняя версия v${remote.version}`;
    bar.style.width = '100%';
    await sleep(manual ? 900 : 400);
    return remote.version;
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
  // 4 файла одновременно: каждая загрузка ограничена по времени, чтобы сеть не зависала бесконечно.
  const queue = [...remote.files];
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const f = queue.shift();
      try {
        const res = await fetchTimeout(f.path + '?v=' + remote.version, { cache: 'no-store' }, 25000);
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
  try { await navigator.serviceWorker.register('sw.js'); } catch (e) { console.warn('SW', e); }
}

// ================= СЕРВЕРЫ =================
const servers = [];
let selected = 0;
let userPicked = false;

async function probe(url) {
  if (url.startsWith('relay:')) return relayProbe(url.slice(6));
  // url вида ws(s)://host:port → http(s)://host:port/status
  const http = url.replace(/^ws/, 'http').replace(/\/ws\/?$/, '') + '/status';
  const t0 = performance.now();
  try {
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 2500);
    const r = await fetch(http, { signal: ctl.signal, cache: 'no-store' });
    const j = await r.json();
    return { ok: true, online: j.online, max: j.max, name: j.name, ping: Math.round(performance.now() - t0) };
  } catch { return { ok: false }; }
}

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
    remoteServers = await loadServerList('https://vexorium.onrender.com/servers.json?t=' + Date.now());
  }
  if (!Array.isArray(remoteServers) || !remoteServers.length) {
    remoteServers = await loadServerList('https://raw.githubusercontent.com/tyronik2x2v2-stack/GTA-CRIMINAL/main/www/servers.json?t=' + Date.now());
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
    if (r.ok) { s.online = r.online; s.max = r.max; s.ping = r.ping; if (r.name) s.name = r.name; }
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
    if (r.ok) { s.waking = false; s.online = r.online; s.max = r.max; s.ping = r.ping; if (r.name) s.name = r.name; renderServers(); return; }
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
    d.style.setProperty('--c', s.color);
    let info;
    if (s.pending) info = '<span class="st-wait">проверка</span>';
    else if (s.waking) info = '<span class="st-wait">запускается…</span>';
    else if (!s.ok) info = '<span class="st-off">недоступен</span>';
    else if (s.online == null) info = '<div class="srv-online">∞</div><span class="st-bots">боты-жители</span>';
    else {
      const bars = s.ping < 80 ? 4 : s.ping < 150 ? 3 : s.ping < 300 ? 2 : 1;
      const load = s.max ? Math.min(100, Math.max(3, (s.online / s.max) * 100)) : 0;
      info = `<div class="srv-online"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5a6.5 6.5 0 0 1 3.5 5.5"/></svg>${s.online}<small>/${s.max}</small></div>`
        + `<div class="srv-load"><i style="width:${load.toFixed(0)}%"></i></div>`
        + `<div class="srv-ping ${bars >= 3 ? '' : bars === 2 ? 'mid' : 'bad'}"><em>${s.ping} мс</em>${[4, 6, 8, 10].map((h, k) => `<b style="height:${h}px" class="${k < bars ? 'on' : ''}"></b>`).join('')}</div>`;
    }
    const tags = srvTags(s);
    d.innerHTML = `<div class="srv-ico"><i class="srv-chk"></i></div><div class="srv-main"><div class="srv-name"></div><div class="srv-desc"></div>${tags.length ? `<div class="srv-tags">${tags.map((t, k) => `<span class="${k === 0 && isAccountServer(s) ? 'hot' : ''}">${t}</span>`).join('')}</div>` : ''}</div><div class="srv-info">${info}</div>`;
    d.querySelector('.srv-ico').prepend(s.id === 'offline' ? '1P' : s.id === 'shared' ? 'ALL' : String(servers.filter((x) => isAccountServer(x)).indexOf(s) + 1 || '#'));
    d.querySelector('.srv-name').textContent = s.name;
    d.querySelector('.srv-desc').textContent = s.desc;
    d.onclick = () => { sfx.click(); selected = i; userPicked = true; renderServers(); };
    if (!first) d.style.animation = 'none';
    list.appendChild(d);
  });
  $('online-total').textContent = any ? total : '—';
  const sel = servers[selected];
  $('play-sub').textContent = sel && !sel.add ? sel.name : '';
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
    <div class="news-tip"><b>Совет:</b> начните с мэрии — получите пособие, устройтесь грузчиком или шахтёром, сдайте на права и купите первую машину.</div>`;
  $('news-card').querySelectorAll('li').forEach((li, i) => (li.textContent = notes[i]));
  $('news-card').querySelector('.news-x').onclick = () => { sfx.click(); toggleNews(false); };
}

function toggleNews(on) {
  $('menu').classList.toggle('news-open', on);
  $('news-card').scrollTop = 0;
}

function renderAcc() {
  const last = lastAccount();
  const el = $('menu-acc');
  el.innerHTML = '<div class="av"></div><div><b></b><span></span></div>';
  const ini = last ? last.name.split('_').map((p) => p[0] || '').join('').slice(0, 2).toUpperCase() : '?';
  el.querySelector('.av').textContent = ini;
  el.querySelector('b').textContent = last ? last.name : 'Новый игрок';
  el.querySelector('span').textContent = last ? (hasRemember() ? 'Вход сохранён ✓' : 'Последний вход') : 'Нажмите «Играть» и создайте персонажа';
  el.querySelector('span').classList.toggle('ok', !!last && hasRemember());
  if (hasRemember()) {
    const b = document.createElement('button');
    b.className = 'acc-out';
    b.textContent = 'Выйти';
    b.title = 'Выйти из аккаунта на этом устройстве';
    b.onclick = (e) => { e.stopPropagation(); sfx.click(); forgetRemember(); renderAcc(); toast('Вы вышли из аккаунта на этом устройстве'); };
    el.appendChild(b);
  }
}

// ================= ВХОД / РЕГИСТРАЦИЯ =================
let skinIdx = 0;
let preview = null;

function startPreview() {
  if (preview) return preview;
  const canvas = $('skin-canvas');
  const mobile = matchMedia('(pointer: coarse)').matches || /iPhone|iPad|Android/i.test(navigator.userAgent);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas, antialias: !mobile, alpha: true, powerPreference: 'low-power',
      stencil: false, depth: true, preserveDrawingBuffer: false,
    });
  } catch (e) {
    console.warn('3D-превью меню недоступно:', e);
    return null;
  }
  renderer.setPixelRatio(Math.min(mobile ? 1.15 : 1.5, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2('#11101d', 0.035);
  scene.add(new THREE.HemisphereLight('#d9d8ff', '#191629', 1.7));
  const key = new THREE.DirectionalLight('#fff0df', 2.1);
  key.position.set(2.8, 5, 4);
  scene.add(key);
  const rim = new THREE.DirectionalLight('#a855f7', 2.4);
  rim.position.set(-3, 3.2, -2.5);
  scene.add(rim);
  const fill = new THREE.PointLight('#6d28d9', 1.4, 12);
  fill.position.set(2, 1.5, 2);
  scene.add(fill);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 18),
    new THREE.MeshStandardMaterial({ color: '#151321', roughness: 0.92, metalness: 0.08 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.045;
  scene.add(floor);
  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(1.18, 0.012, 6, 72),
    new THREE.MeshBasicMaterial({ color: '#a855f7', transparent: true, opacity: 0.72 })
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.015;
  scene.add(halo);

  // Компактный трёхмерный силуэт ночного города — без тяжёлых текстур и постобработки.
  const city = new THREE.Group();
  const buildingMat = new THREE.MeshStandardMaterial({ color: '#242238', roughness: 0.82, metalness: 0.12 });
  const windowMat = new THREE.MeshBasicMaterial({ color: '#a78bfa', transparent: true, opacity: 0.5 });
  const blocks = [
    [-3.5, -3.6, 1.15, 2.8, 0.9], [-2.25, -4.2, 0.9, 3.8, 0.8],
    [2.4, -4.1, 1.1, 3.4, 0.85], [3.65, -3.4, 0.85, 2.3, 0.8],
    [-4.2, -1.8, 0.75, 1.8, 0.75], [4.35, -1.7, 0.8, 2.1, 0.75],
  ];
  for (const [x, z, width, height, depth] of blocks) {
    const building = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), buildingMat);
    building.position.set(x, height / 2 - 0.05, z);
    city.add(building);
    const rows = Math.max(2, Math.floor(height * 1.4));
    for (let row = 0; row < rows; row++) {
      const window = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.055, 0.012), windowMat);
      window.position.set(x, 0.3 + row * 0.42, z + depth / 2 + 0.008);
      city.add(window);
    }
  }
  scene.add(city);

  let human = null;
  const setSkin = (i) => {
    const skin = SKINS[i] || SKINS[0];
    if (human) scene.remove(human.group);
    human = makeHuman(skin.id);
    human.group.position.set(0, 0, 0);
    scene.add(human.group);
    $('skin-name').textContent = skin.name;
  };
  setSkin(skinIdx);

  const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
  cam.position.set(0.12, 1.28, 5.2);
  cam.lookAt(0, 0.94, 0);
  let time = 0, last = 0, lastW = 0, lastH = 0, frame = 0, drag = 0;
  let pointer = null, pointerX = 0;
  const onDown = (event) => {
    pointer = event.pointerId;
    pointerX = event.clientX;
    try { canvas.setPointerCapture(pointer); } catch {}
  };
  const onMove = (event) => {
    if (pointer !== event.pointerId) return;
    drag += (event.clientX - pointerX) * 0.009;
    pointerX = event.clientX;
  };
  const onUp = (event) => {
    if (pointer !== event.pointerId) return;
    pointer = null;
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);

  let alive = true;
  const loop = (now) => {
    if (!alive) return;
    frame = requestAnimationFrame(loop);
    if (document.hidden || (!$('menu').classList.contains('active') && !$('auth').classList.contains('active'))) return;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 2 || h < 2) return;
    const interval = mobile ? 1000 / 30 : 1000 / 60;
    if (now - last < interval) return;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 30;
    last = now;
    if (w !== lastW || h !== lastH) {
      lastW = w; lastH = h;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      cam.updateProjectionMatrix();
    }
    time += dt;
    animateHuman(human, dt, time, 0, 'idle');
    human.group.rotation.y = Math.sin(time * 0.34) * 0.16 + drag;
    cam.position.x = Math.sin(time * 0.19) * 0.13;
    cam.position.y = 1.27 + Math.sin(time * 0.55) * 0.025;
    cam.lookAt(0, 0.92, 0);
    halo.rotation.z = time * 0.12;
    fill.intensity = 1.2 + Math.sin(time * 1.5) * 0.18;
    renderer.render(scene, cam);
  };
  frame = requestAnimationFrame(loop);
  preview = {
    setSkin,
    stop: () => {
      if (!alive) return;
      alive = false;
      cancelAnimationFrame(frame);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
  return preview;
}

// сетевой сервер (не оффлайн-режим): в него не пускаем устаревшее приложение
const isOnlineServer = (s) => !!s.url;

async function openAuth() {
  const s = servers[selected];
  if (!s.ok && !isAccountServer(s)) { toast('Сервер недоступен'); return; }
  if (isOnlineServer(s) && isNative()) {
    await checkLatest();
    if (needsUpdate()) { sfx.error(); showUpdate(); return; }
  }
  localStorage.setItem('crp_last_server', s.id);
  show('auth');
  $('auth-stage').appendChild($('skin-canvas'));
  $('auth-server').textContent = 'Сервер: ' + s.name;
  $('auth-err').textContent = '';
  const last = lastAccount();
  if (last && last.server === s.id) { $('login-name').value = last.name; switchTab('login'); }
  else switchTab(last ? 'login' : 'reg');
  // «Запомнить меня»: входим сразу, без пароля
  const rem = getRemember(s.id);
  if (rem) {
    switchTab('login');
    $('login-name').value = rem.name;
    if (isAccountServer(s)) {
      if (rem.token) serverAuth(s, 'token', rem.name, '', null, { token: rem.token });
    } else {
      const r = loginLocal(s.id, rem.name);
      if (r.ok) launch(r.profile, s); else { forgetRemember(s.id); err(r.error); }
    }
  }
}

const rememberOn = (mode) => $(mode === 'reg' ? 'reg-remember' : 'login-remember').checked;
function setAuthBusy(button, busy) {
  button.disabled = busy;
  button.classList.toggle('is-loading', busy);
  button.setAttribute('aria-busy', busy ? 'true' : 'false');
}

function switchTab(tab) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('tab-login').classList.toggle('hidden', tab !== 'login');
  $('tab-reg').classList.toggle('hidden', tab !== 'reg');
  $('skin-panel').classList.toggle('hidden', tab !== 'reg');
  $('auth-hero').classList.toggle('hidden', tab === 'reg');
  $('auth-err').textContent = '';
}

const NAME_RE = /^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/;

async function doRegister() {
  const s = servers[selected];
  const name = $('reg-name').value.trim();
  const pass = $('reg-pass').value;
  if (pass !== $('reg-pass-confirm').value) { err('Пароли не совпадают. Проверьте повторный ввод.'); $('reg-pass-confirm').focus(); return; }
  const age = Math.max(18, Math.min(70, Number($('reg-age').value) || 21));
  if (!NAME_RE.test(name)) { err('Ник должен быть в формате Имя_Фамилия латиницей (Ivan_Petrov)'); return; }
  if (pass.length < 4) { err('Пароль должен быть не короче 4 символов'); return; }
  const gender = $('reg-gender').value;
  if (SKINS[skinIdx].gender !== gender) { err('Выберите скин, подходящий по полу'); return; }
  if (isAccountServer(s)) { serverAuth(s, 'reg', name, pass, { gender, skin: skinIdx, age }); return; }
  const button = $('btn-reg');
  setAuthBusy(button, true);
  try {
    const r = await registerAccount(s.id, name, pass, newProfile(name, gender, skinIdx, age));
    if (!r.ok) { err(r.error); return; }
    if (rememberOn('reg')) setRemember(s.id, { name }); else forgetRemember(s.id);
    launch(r.profile, s);
  } catch (e) {
    err('Не удалось создать аккаунт. Проверьте соединение и попробуйте снова.');
    console.error('Local registration failed:', e);
  } finally {
    setAuthBusy(button, false);
  }
}

// сервер с аккаунтами: обычный ws-сервер (не общий relay и не оффлайн)
const isAccountServer = (s) => !!s.url && !s.url.startsWith('relay:');

async function serverAuth(s, mode, name, pass, data, extra = {}) {
  const btn = mode === 'reg' ? $('btn-reg') : $('btn-login');
  setAuthBusy(btn, true);
  $('auth-err').style.color = '#ccc';
  $('auth-err').textContent = mode === 'token' ? `Вход как ${name}...` : 'Подключаемся к серверу…';
  const pendingHint = setTimeout(() => {
    if ($('auth').classList.contains('active')) $('auth-err').textContent = 'Сервер может запускаться после простоя. Не закрывайте игру — соединение ещё проверяется…';
  }, 4500);
  const net = new Net(s.url);
  net.onForcedExit = ({ message }) => {
    try { sessionStorage.setItem('vx_lobby_notice', message || 'Сетевой сеанс завершён.'); } catch {}
    location.reload();
  };
  const remember = mode !== 'token' && rememberOn(mode);
  let r;
  try {
    r = await net.auth(mode, name, pass, data, { ...extra, remember });
  } catch (e) {
    clearTimeout(pendingHint);
    net.close();
    setAuthBusy(btn, false);
    $('auth-err').style.color = '';
    err('Не удалось связаться с сервером. Попробуйте ещё раз.');
    console.error('Server authentication failed:', e);
    return;
  }
  clearTimeout(pendingHint);
  setAuthBusy(btn, false);
  $('auth-err').style.color = '';
  if (!r.ok) {
    net.close();
    if (r.update) showUpdate(r.update, []);
    if (r.relogin) { forgetRemember(s.id); $('login-pass').value = ''; $('login-pass').focus(); }
    err(r.error);
    return;
  }
  if (r.token) setRemember(s.id, { name, token: r.token });
  else if (mode !== 'token') forgetRemember(s.id);
  localStorage.setItem('crp_last_account', JSON.stringify({ server: s.id, name }));
  launch(r.profile, s, net);
}

async function doLogin() {
  const s = servers[selected];
  if (isAccountServer(s)) { serverAuth(s, 'login', $('login-name').value.trim(), $('login-pass').value); return; }
  const name = $('login-name').value.trim();
  const button = $('btn-login');
  setAuthBusy(button, true);
  try {
    const r = await loginAccount(s.id, name, $('login-pass').value);
    if (!r.ok) { err(r.error); return; }
    if (rememberOn('login')) setRemember(s.id, { name }); else forgetRemember(s.id);
    launch(r.profile, s);
  } catch (e) {
    err('Не удалось выполнить вход. Попробуйте ещё раз.');
    console.error('Local login failed:', e);
  } finally {
    setAuthBusy(button, false);
  }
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

async function launch(profile, server, net = null) {
  preview?.stop(); preview = null;
  menuMusic(false);
  show('boot');
  const status = $('boot-status'), bar = $('boot-bar');
  $('boot-sub').textContent = server.name;
  try { await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }); } catch {}
  try { await screen.orientation?.lock?.('landscape'); } catch {}
  await startGame({
    profile, server, settings, net,
    saveProfile: (p) => (net ? net.save(p) : saveProfile(server.id, p)),
    openSettings: (apply) => openSettings(settings, apply, { inGame: true, net }),
    onLoad: (t, k) => { status.textContent = t; bar.style.width = k * 100 + '%'; },
  });
  show('game');
}

// ================= СТАРТ =================
async function boot() {
  document.addEventListener('touchstart', initAudio, { once: true });
  document.addEventListener('mousedown', initAudio, { once: true });
  document.addEventListener('keydown', initAudio, { once: true });
  registerSW();
  const ver = await checkUpdates();
  $('boot-status').textContent = 'Загрузка 3D-моделей и текстур...';
  await loadAssets((k, url) => {
    $('boot-bar').style.width = (k * 100).toFixed(1) + '%';
    $('boot-sub').textContent = url.replace(/^assets\//, '');
  });
  $('boot-sub').textContent = '';
  $('menu-ver').textContent = 'Версия ' + ver;
  startPreview();
  renderNews();
  show('menu');
  offerNotificationPermission();
  menuMusic(true);
  try {
    const notice = sessionStorage.getItem('vx_lobby_notice');
    if (notice) { sessionStorage.removeItem('vx_lobby_notice'); toast(notice, 5000); }
  } catch {}
  renderAcc();
  buildServers();
  // обязательное обновление приложения: проверяем при каждом запуске и потом каждые 5 минут
  const updCheck = async (force) => { await checkLatest(force); if (needsUpdate() && $('menu').classList.contains('active')) showUpdate(); };
  updCheck(true);
  setInterval(() => updCheck(true), 300000);
  $('btn-add-srv').onclick = (e) => { e.preventDefault(); sfx.click(); addServer(); };

  $('btn-play').onclick = () => { initAudio(); sfx.click(); toggleNews(false); openAuth(); };
  $('btn-settings').onclick = () => { sfx.click(); openSettings(settings, () => buildServers(), { allowWipe: true }); };
  $('btn-exit').onclick = () => {
    sfx.click();
    if (typeof window.Capacitor?.Plugins?.VxExit?.exitApp === 'function') {
      window.Capacitor.Plugins.VxExit.exitApp();
      return;
    }
    if (typeof window.Capacitor?.Plugins?.App?.exitApp === 'function') {
      window.Capacitor.Plugins.App.exitApp();
      return;
    }
    window.close();
    setTimeout(() => {
      if (document.visibilityState === 'visible') toast('Чтобы выйти, закройте окно или приложение средствами устройства.', 4500);
    }, 120);
  };
  $('btn-news').onclick = () => { sfx.click(); toggleNews(!$('menu').classList.contains('news-open')); };
  $('news-backdrop').onclick = () => toggleNews(false);
  $('btn-check-upd').onclick = async (e) => { e.preventDefault(); show('boot'); await checkUpdates(true); show('menu'); };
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
  $('reg-pass-confirm').onkeydown = (e) => { if (e.key === 'Enter') doRegister(); };
  $('login-pass').onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };
  $('btn-auth-back').onclick = () => { $('menu-character-stage').appendChild($('skin-canvas')); show('menu'); };
  const genderSeg = () => document.querySelectorAll('#gender-seg button').forEach((b) => b.classList.toggle('on', b.dataset.g === $('reg-gender').value));
  const syncGender = () => { $('reg-gender').value = SKINS[skinIdx].gender; genderSeg(); };
  document.querySelectorAll('#gender-seg button').forEach((b) => (b.onclick = () => { sfx.click(); $('reg-gender').value = b.dataset.g; $('reg-gender').onchange(); }));
  document.querySelectorAll('#auth .eye').forEach((b) => (b.onclick = () => { const i = $(b.dataset.for); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.classList.toggle('on', show); }));
  document.querySelectorAll('#auth [data-goto]').forEach((a) => (a.onclick = (e) => { e.preventDefault(); sfx.click(); switchTab(a.dataset.goto); }));
  $('reg-pass').onkeydown = (e) => { if (e.key === 'Enter') doRegister(); };
  // как на RP-серверах: все начинают «с нуля» — стартовые скины бездомных
  const START = SKINS.filter((x) => x.start).map((x) => x.id);
  const step = (d) => { skinIdx = START[(START.indexOf(skinIdx) + d + START.length) % START.length]; preview?.setSkin(skinIdx); syncGender(); sfx.click(); };
  $('skin-prev').onclick = () => step(-1);
  $('skin-next').onclick = () => step(1);
  $('reg-gender').onchange = () => {
    const g = $('reg-gender').value;
    if (SKINS[skinIdx].gender !== g) { skinIdx = SKINS.find((s) => s.start && s.gender === g).id; preview?.setSkin(skinIdx); }
    genderSeg();
  };
  syncGender();
}

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });

boot().catch((e) => {
  console.error(e);
  $('boot-status').textContent = 'Ошибка запуска: ' + e.message;
});
