// Лаунчер: проверка и загрузка обновлений, выбор сервера, вход/регистрация, запуск игры.
import * as THREE from '../lib/three.module.min.js';
import { VERSION, G } from './state.js';
import { loadSettings, saveSettings, registerAccount, loginAccount, newProfile, saveProfile, lastAccount } from './storage.js';
import { $, toast } from './ui.js';
import { initAudio, sfx, menuMusic } from './audio.js';
import { openSettings } from './settings.js';
import { makeHuman, animateHuman, SKINS } from './models.js';
import { startGame } from './game.js';
import { loadAssets } from './assets.js';
import { relayProbe } from './relay.js';
import { Net } from './net.js';

const settings = loadSettings();
G.settings = settings;
const CACHE_PREFIX = 'crp-v';
const INSTALLED_KEY = 'crp_installed_version';

function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.remove('active'));
  $(id).classList.add('active');
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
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
  const hasCache = 'caches' in window && 'serviceWorker' in navigator && location.protocol.startsWith('http');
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
  for (const f of remote.files) {
    sub.textContent = `${f.path} · ${fmtSize(done)} / ${fmtSize(total)}`;
    try {
      const res = await fetch(f.path + '?v=' + remote.version, { cache: 'no-store' });
      if (res.ok) await cache.put(f.path, res);
    } catch { /* пропуск, догрузится из сети */ }
    done += f.size;
    bar.style.width = (5 + (done / total) * 95).toFixed(1) + '%';
  }
  sub.textContent = `Загружено ${fmtSize(total)}`;
  // удалить старые версии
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

// ================= АВТООБНОВЛЕНИЕ ПРИЛОЖЕНИЯ =================
// Приложение (iPhone/Android) содержит игру внутри себя. При запуске оно сверяет версию с GitHub;
// если вышла новее — открывает свежую игру с официального сервера (там она обновляется сама при каждом выпуске).
// Локальные данные (настройки, оффлайн-аккаунты) переносятся вместе с переходом.
const UPDATE_HOST = 'https://vexorium.onrender.com/';
const UPDATE_CHECK = 'https://raw.githubusercontent.com/tyronik2x2v2-stack/GTA-CRIMINAL/claude/happy-euler-evrbgb/www/version.json';
const isNativeApp = () => location.protocol === 'app:' || !!window.Capacitor?.isNativePlatform?.();
const cmpVer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); } return 0; };
async function fetchJson(url, ms) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
}
async function nativeAutoUpdate() {
  if (!isNativeApp() || location.origin === new URL(UPDATE_HOST).origin) return;
  const status = $('boot-status'), bar = $('boot-bar'), sub = $('boot-sub');
  $('boot-ver').textContent = `Клиент v${VERSION}`;
  status.textContent = 'Проверка обновлений...';
  bar.style.width = '8%';
  const remote = await fetchJson(UPDATE_CHECK + '?t=' + Date.now(), 7000);
  if (!remote?.version || cmpVer(remote.version, VERSION) <= 0) return;
  status.textContent = `Найдено обновление v${VERSION} → v${remote.version}`;
  sub.textContent = 'Подключение к серверу обновлений...';
  // бесплатный сервер может «просыпаться» до минуты — показываем прогресс ожидания
  let k = 8;
  const tick = setInterval(() => { k = Math.min(92, k + (95 - k) * 0.04); bar.style.width = k.toFixed(1) + '%'; }, 300);
  const live = await fetchJson(UPDATE_HOST + 'version.json?t=' + Date.now(), 75000);
  clearInterval(tick);
  if (!live?.version || cmpVer(live.version, VERSION) <= 0) { sub.textContent = 'Сервер обновлений ещё не готов — запуск установленной версии'; await sleep(1200); sub.textContent = ''; return; }
  bar.style.width = '100%';
  status.textContent = `Запуск Vexorium v${live.version}...`;
  sub.textContent = '';
  // перенос локальных данных на страницу обновлённой игры
  const data = {};
  for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); if (key.startsWith('crp_') && key !== INSTALLED_KEY) data[key] = localStorage.getItem(key); }
  let mig = '';
  try { mig = btoa(unescape(encodeURIComponent(JSON.stringify(data)))); } catch {}
  location.href = UPDATE_HOST + 'index.html?app=1#mig=' + mig;
  await sleep(60000);
}

async function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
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
  servers.push({ id: 'shared', name: 'Vexorium · Общий (без аккаунтов)', desc: 'Резервный, пока не запущен официальный сервер · прогресс на телефоне', color: '#51cf66', url: 'relay:main', pending: true });
  servers.push({ id: 'offline', name: 'Vexorium · Оффлайн', desc: 'Одиночная игра · город с ботами-жителями', color: '#ffd43b', url: null, online: null, ping: 0, ok: true });
  // если игра открыта с нашего же сервера (node server) — он появится автоматически
  if (location.protocol.startsWith('http')) {
    const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
    servers.push({ id: 'host', name: 'Vexorium · Онлайн', desc: location.host, color: '#ff6b6b', url, pending: true });
  }
  // публичные серверы из servers.json (приходит вместе с обновлениями)
  // список официальных серверов: из обновления и с GitHub (появляется у всех без переустановки)
  const lists = await Promise.all([
    'servers.json?t=' + Date.now(),
    'https://raw.githubusercontent.com/tyronik2x2v2-stack/GTA-CRIMINAL/claude/happy-euler-evrbgb/www/servers.json?t=' + Date.now(),
  ].map(async (u) => {
    try { const ctl = new AbortController(); setTimeout(() => ctl.abort(), 4000); const r = await fetch(u, { cache: 'no-store', signal: ctl.signal }); return r.ok ? await r.json() : []; } catch { return []; }
  }));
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
  list.innerHTML = '';
  let total = 0, any = false;
  servers.forEach((s, i) => {
    if (s.add) return;
    if (s.ok && s.online != null) { total += s.online; any = true; }
    const d = document.createElement('div');
    d.className = 'srv' + (i === selected ? ' sel' : '') + (!s.pending && !s.ok ? ' off' : '');
    d.style.setProperty('--c', s.color);
    let info;
    if (s.pending) info = '<span class="wait">проверка…</span>';
    else if (!s.ok) info = '<span class="off">недоступен</span>';
    else if (s.online == null) info = '<div class="srv-online">∞ <small>боты</small></div>';
    else {
      const bars = s.ping < 80 ? 4 : s.ping < 150 ? 3 : s.ping < 300 ? 2 : 1;
      info = `<div class="srv-online">${s.online}<small>/${s.max}</small></div><div class="srv-ping"><em>${s.ping} мс</em>${[5, 7, 9, 11].map((h, k) => `<b style="height:${h}px" class="${k < bars ? 'on' : ''}"></b>`).join('')}</div>`;
    }
    const tags = srvTags(s);
    d.innerHTML = `<div class="srv-ico"></div><div class="srv-main"><div class="srv-name"></div><div class="srv-desc"></div>${tags.length ? `<div class="srv-tags">${tags.map((t, k) => `<span class="${k === 0 && isAccountServer(s) ? 'hot' : ''}">${t}</span>`).join('')}</div>` : ''}</div><div class="srv-info">${info}</div>`;
    d.querySelector('.srv-ico').textContent = s.id === 'offline' ? '1P' : s.id === 'shared' ? 'ALL' : String(servers.filter((x) => isAccountServer(x)).indexOf(s) + 1 || '#');
    d.querySelector('.srv-name').textContent = s.name;
    d.querySelector('.srv-desc').textContent = s.desc;
    d.onclick = () => { sfx.click(); selected = i; userPicked = true; renderServers(); };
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
  $('news-card').innerHTML = `<div class="news-head"><h3>Что нового</h3><span class="ver">v${ver}</span></div><ul class="news-list">${notes.map(() => '<li></li>').join('')}</ul>
    <div class="news-tip">Совет: начните с мэрии — получите пособие, устройтесь грузчиком или шахтёром, сдайте на права и купите первую машину.</div>`;
  $('news-card').querySelectorAll('li').forEach((li, i) => (li.textContent = notes[i]));
}

function renderAcc() {
  const last = lastAccount();
  const el = $('menu-acc');
  el.innerHTML = '<div class="av"></div><div><b></b><span></span></div>';
  const ini = last ? last.name.split('_').map((p) => p[0] || '').join('').slice(0, 2).toUpperCase() : '?';
  el.querySelector('.av').textContent = ini;
  el.querySelector('b').textContent = last ? last.name : 'Новый игрок';
  el.querySelector('span').textContent = last ? 'Последний вход' : 'Нажмите «Играть» и зарегистрируйтесь';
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
  const rim = new THREE.DirectionalLight('#ff9f1c', 1.4); rim.position.set(-3, 2, -3); scene.add(rim);
  const cam = new THREE.PerspectiveCamera(35, 1, 0.1, 50);
  cam.position.set(0, 1.3, 5.2); cam.lookAt(0, 1, 0);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(1.2, 32), new THREE.MeshBasicMaterial({ color: '#ff9f1c', transparent: true, opacity: 0.25 }));
  floor.rotation.x = -Math.PI / 2; scene.add(floor);
  let human = null;
  const setSkin = (i) => {
    if (human) scene.remove(human.group);
    human = makeHuman(i);
    scene.add(human.group);
    $('skin-name').textContent = SKINS[i].name;
  };
  setSkin(skinIdx);
  let t = 0, alive = true;
  const loop = () => {
    if (!alive) return;
    requestAnimationFrame(loop);
    t += 0.016;
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.floor(w * renderer.getPixelRatio())) { renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); }
    human.group.rotation.y = Math.sin(t * 0.5) * 0.6;
    animateHuman(human, 0.016, t, 0, SKINS[skinIdx].start ? 'beg' : 'idle');
    renderer.render(scene, cam);
  };
  loop();
  preview = { setSkin, stop: () => { alive = false; renderer.dispose(); renderer.forceContextLoss(); } };
}

function openAuth() {
  const s = servers[selected];
  if (!s.ok) { toast('Сервер недоступен'); return; }
  localStorage.setItem('crp_last_server', s.id);
  show('auth');
  $('auth-server').textContent = 'Сервер: ' + s.name;
  $('auth-err').textContent = '';
  const last = lastAccount();
  if (last && last.server === s.id) { $('login-name').value = last.name; switchTab('login'); }
  else switchTab(last ? 'login' : 'reg');
  if (!preview) startPreview();
}

function switchTab(tab) {
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));
  $('tab-login').classList.toggle('hidden', tab !== 'login');
  $('tab-reg').classList.toggle('hidden', tab !== 'reg');
  $('skin-panel').classList.toggle('hidden', tab !== 'reg');
  $('auth-err').textContent = '';
}

const NAME_RE = /^[A-Z][a-z]{1,15}_[A-Z][a-z]{1,15}$/;

async function doRegister() {
  const s = servers[selected];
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
  launch(r.profile, s);
}

// сервер с аккаунтами: обычный ws-сервер (не общий relay и не оффлайн)
const isAccountServer = (s) => !!s.url && !s.url.startsWith('relay:');

async function serverAuth(s, mode, name, pass, data) {
  const btn = mode === 'reg' ? $('btn-reg') : $('btn-login');
  btn.disabled = true;
  $('auth-err').style.color = '#ccc';
  $('auth-err').textContent = 'Подключение к серверу...';
  const net = new Net(s.url);
  const r = await net.auth(mode, name, pass, data);
  btn.disabled = false;
  $('auth-err').style.color = '';
  if (!r.ok) { err(r.error); net.close(); return; }
  localStorage.setItem('crp_last_acc', JSON.stringify({ server: s.id, name }));
  launch(r.profile, s, net);
}

async function doLogin() {
  const s = servers[selected];
  if (isAccountServer(s)) { serverAuth(s, 'login', $('login-name').value.trim(), $('login-pass').value); return; }
  const r = await loginAccount(s.id, $('login-name').value.trim(), $('login-pass').value);
  if (!r.ok) { err(r.error); return; }
  launch(r.profile, s);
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
    openSettings: (apply) => openSettings(settings, apply, { inGame: true }),
    onLoad: (t, k) => { status.textContent = t; bar.style.width = k * 100 + '%'; },
  });
  show('game');
}

// ================= СТАРТ =================
async function boot() {
  document.addEventListener('touchstart', initAudio, { once: true });
  document.addEventListener('mousedown', initAudio, { once: true });
  document.addEventListener('keydown', initAudio, { once: true });
  await nativeAutoUpdate();
  registerSW();
  const ver = await checkUpdates();
  $('boot-status').textContent = 'Загрузка 3D-моделей и текстур...';
  await loadAssets((k, url) => {
    $('boot-bar').style.width = (k * 100).toFixed(1) + '%';
    $('boot-sub').textContent = url.replace(/^assets\//, '');
  });
  $('boot-sub').textContent = '';
  $('menu-ver').textContent = 'Версия ' + ver;
  renderNews();
  show('menu');
  menuMusic(true);
  renderAcc();
  buildServers();
  $('btn-add-srv').onclick = (e) => { e.preventDefault(); sfx.click(); addServer(); };

  $('btn-play').onclick = () => { initAudio(); sfx.click(); openAuth(); };
  $('btn-settings').onclick = () => { sfx.click(); openSettings(settings, () => buildServers(), { allowWipe: true }); };
  $('btn-news').onclick = () => { sfx.click(); $('news-card').scrollIntoView({ behavior: 'smooth' }); toast('Список изменений — в блоке новостей'); };
  $('btn-check-upd').onclick = async (e) => { e.preventDefault(); show('boot'); await checkUpdates(true); show('menu'); };
  $('btn-install').onclick = (e) => {
    e.preventDefault();
    if (deferredInstall) { deferredInstall.prompt(); deferredInstall = null; return; }
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    toast(ios ? 'Safari → «Поделиться» → «На экран Домой»' : 'Меню браузера → «Установить приложение» / «Добавить на главный экран»', 5000);
  };
  document.querySelectorAll('.tab').forEach((t) => (t.onclick = () => { sfx.click(); switchTab(t.dataset.tab); }));
  $('btn-login').onclick = doLogin;
  $('btn-reg').onclick = doRegister;
  $('login-pass').onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };
  $('btn-auth-back').onclick = () => { preview?.stop(); preview = null; show('menu'); };
  const syncGender = () => { $('reg-gender').value = SKINS[skinIdx].gender; };
  // как на RP-серверах: все начинают «с нуля» — стартовые скины бездомных
  const START = SKINS.filter((x) => x.start).map((x) => x.id);
  const step = (d) => { skinIdx = START[(START.indexOf(skinIdx) + d + START.length) % START.length]; preview?.setSkin(skinIdx); syncGender(); sfx.click(); };
  $('skin-prev').onclick = () => step(-1);
  $('skin-next').onclick = () => step(1);
  $('reg-gender').onchange = () => {
    const g = $('reg-gender').value;
    if (SKINS[skinIdx].gender !== g) { skinIdx = SKINS.find((s) => s.start && s.gender === g).id; preview?.setSkin(skinIdx); }
  };
}

let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });

boot().catch((e) => {
  console.error(e);
  $('boot-status').textContent = 'Ошибка запуска: ' + e.message;
});
