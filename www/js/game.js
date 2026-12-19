// Запуск игрового мира и главный цикл.
import * as THREE from '../lib/three.module.min.js';
import { G, randi, clamp, lerp } from './state.js';
import { World } from './world.js';
import { Player } from './player.js';
import { AI } from './ai.js';
import { Gameplay } from './gameplay.js';
import { Phone } from './phone.js';
import { Net } from './net.js';
import { initInput, on, input, isPC, applyControlMode } from './input.js';
import { chat, initChat, openChat, rpCommands, closeChat } from './chat.js';
import { $, updateHud, drawMinimap, openBigMap, notify, dialogOpen, confirmBox } from './ui.js';
import { sfx, engineSound, setVolume } from './audio.js';
import { makeHuman } from './models.js';
import { saveSettings } from './storage.js';

const COUNTS = {
  low: { traffic: 8, peds: 10, bots: 8 },
  medium: { traffic: 14, peds: 18, bots: 12 },
  high: { traffic: 20, peds: 28, bots: 16 },
};

let sun, hemi, stars;

export async function startGame({ profile, server, settings, saveProfile, openSettings, onLoad }) {
  G.profile = profile;
  G.settings = settings;
  G.serverName = server.name;
  G.sfx = sfx;
  setVolume(settings.volume);
  onLoad?.('Подготовка графики...', 0.1);

  // ---------- Рендер ----------
  const renderer = new THREE.WebGLRenderer({ antialias: settings.graphics !== 'low', powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('canvas-wrap').appendChild(renderer.domElement);
  G.renderer = renderer;
  const scene = new THREE.Scene();
  G.scene = scene;
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 1200);
  G.camera = camera;

  hemi = new THREE.HemisphereLight('#cfe6ff', '#4a5a3a', 1.1);
  scene.add(hemi);
  sun = new THREE.DirectionalLight('#fff4e0', 1.6);
  sun.shadow.mapSize.set(1024, 1024);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -60; sc.right = sc.top = 60; sc.near = 1; sc.far = 300;
  sun.shadow.bias = -0.0008;
  scene.add(sun, sun.target);
  scene.fog = new THREE.Fog('#a9c8e8', 50, settings.drawDistance);
  // звёзды
  const sg = new THREE.BufferGeometry();
  const sp = new Float32Array(900 * 3);
  for (let i = 0; i < 900; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.random() * 0.45 * Math.PI + 0.05;
    sp[i * 3] = Math.cos(a) * Math.cos(b) * 900; sp[i * 3 + 1] = Math.sin(b) * 900; sp[i * 3 + 2] = Math.sin(a) * Math.cos(b) * 900;
  }
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#fff', size: 2, sizeAttenuation: false, fog: false, transparent: true }));
  scene.add(stars);

  await tick();
  onLoad?.('Генерация города...', 0.3);
  await tick();
  G.world = new World(scene, settings.graphics);

  // ---------- Сеть ----------
  let net = null;
  if (server.url) {
    onLoad?.('Подключение к серверу...', 0.55);
    net = new Net(server.url);
    const ok = await net.connect(profile);
    if (ok) { G.online = true; G.net = net; }
    else { net = null; notify('Сервер недоступен — запущен оффлайн режим', 'err', 5000); }
  }
  if (!G.online) G.playerId = randi(1, 299);

  onLoad?.('Загрузка персонажа...', 0.7);
  await tick();
  const pl = new Player(profile);
  G.player = pl;
  const w = G.world;
  if (profile.house != null && w.houses[profile.house]) {
    const h = w.houses[profile.house];
    pl.x = h.x; pl.z = h.z;
  } else {
    pl.x = w.spawn.x; pl.z = w.spawn.z;
  }
  pl.ry = Math.PI; pl.camYaw = 0;

  onLoad?.('Жители выходят на улицы...', 0.85);
  await tick();
  G.ai = new AI(COUNTS[settings.graphics] || COUNTS.medium);
  const gp = new Gameplay();
  G.gp = gp;
  window.G = G; // для отладки из консоли

  // ---------- Хуки ----------
  G.saveProfile = () => saveProfile(profile);
  G.onHurt = (reason) => { if (reason) notify(reason, 'err', 1500); if (settings.vibration && navigator.vibrate) navigator.vibrate(60); };
  G.rebuildPlayer = () => {
    G.scene.remove(pl.group);
    pl.carryMesh = null;
    pl.h = makeHuman(profile.skin);
    pl.group = pl.h.group;
    G.scene.add(pl.group);
    pl.setCarry(pl.carry);
  };
  G.renameProfile = (name) => {
    chat.sys(`Имя изменено: ${profile.name} → ${name}`);
    profile.name = name;
    G.saveProfile();
  };

  const phone = new Phone(gp, {
    settings: () => openSettings(applySettings),
    exit: async () => {
      if (await confirmBox('Выход', 'Выйти в главное меню? Прогресс сохранится.')) {
        gp.save(); net?.close(); location.reload();
      }
    },
  });
  G.phone = phone;

  // ---------- Ввод ----------
  initInput($('game'));
  on('enter', () => gp.tryEnter());
  on('action', () => gp.action());
  on('chat', () => openChat());
  on('chatSlash', () => openChat('/'));
  on('phone', () => phone.toggle());
  on('map', () => openBigMap());
  on('inventory', () => gp.inventory());
  on('menu', () => { if (phone.isOpen) phone.close(); else openBigMap(); });
  on('horn', () => gp.horn());
  on('lock', () => gp.toggleLock());
  on('engine', () => gp.toggleEngine());
  on('jumpBtn', () => { input.jump = true; });
  on('hints', () => {
    G.settings.pcHints = !G.settings.pcHints;
    applySettings();
    saveSettings(G.settings);
    notify(G.settings.pcHints ? 'Подсказки управления включены' : 'Подсказки управления скрыты (F1 — вернуть)', 'info', 1800);
  });
  // Escape: закрыть верхнее окно, а если всё закрыто — открыть телефон (меню паузы).
  // Работает и когда ввод заблокирован окном.
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName)) return; // чат/поля закрывают себя сами
    if (!$('settings').classList.contains('hidden')) return;                  // настройки закрываются сами
    if (phone.isOpen) { phone.close(); return; }
    if (!$('bigmap').classList.contains('hidden')) { $('bigmap')._close?.(); return; }
    if (!$('dialog-layer').classList.contains('hidden')) { $('dlg-cancel')?.click(); return; }
    if (input.enabled && !gp.dead) phone.open();
  });

  // ---------- ПК-интерфейс: подсказки и захват мыши ----------
  const updatePcUi = () => {
    const pc = isPC();
    const hints = $('pc-hints');
    if (hints) hints.classList.toggle('hidden', !pc || !G.settings.pcHints);
    document.documentElement.classList.toggle('show-hints', !!(pc && G.settings.pcHints));
    const ch = $('pc-cursor-hint');
    if (ch) ch.classList.toggle('hidden', !(pc && input.enabled && !input.locked && G.settings.mouseLock !== false));
    const hint = $('pc-hint');
    if (!pc && hint) hint.classList.add('hidden');
  };
  input.onStateChange = updatePcUi;
  updatePcUi();
  window.addEventListener('crp-hints', () => {
    G.settings.pcHints = true;
    applySettings();
    saveSettings(G.settings);
    notify('Панель управления включена', 'info', 1800);
  });

  initChat({ ...rpCommands(), ...gp.commands(), settings: () => openSettings(applySettings), menu: () => phone.open() });

  function applySettings() {
    const s = G.settings;
    const dpr = window.devicePixelRatio || 1;
    const pr = s.graphics === 'low' ? Math.min(dpr, 1) * 0.75 : s.graphics === 'medium' ? Math.min(dpr, 1.5) : Math.min(dpr, 2);
    renderer.setPixelRatio(pr);
    renderer.shadowMap.enabled = !!s.shadows;
    sun.castShadow = !!s.shadows;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    camera.far = s.drawDistance + 400;
    camera.updateProjectionMatrix();
    scene.fog.far = s.drawDistance;
    scene.fog.near = s.drawDistance * 0.25;
    setVolume(s.volume);
    $('fps').classList.toggle('hidden', !s.showFps);
    const pcHintsEl = $('pc-hints');
    if (pcHintsEl) pcHintsEl.classList.toggle('hidden', !isPC() || !s.pcHints);
    document.documentElement.classList.toggle('show-hints', !!(isPC() && s.pcHints));
    document.documentElement.style.setProperty('--joy', s.joystickSize);
    document.documentElement.style.setProperty('--btn-op', s.buttonsOpacity);
    document.documentElement.style.setProperty('--chat-size', s.chatSize);
    for (const p of [...G.peds, ...G.remotes.values()]) if (p.tag) p.tag.visible = s.nametags;
    chat.addLine('', '#000'); // перерисовать чат
    resize();
  }

  function resize() {
    const wv = window.innerWidth, hv = window.innerHeight;
    renderer.setSize(wv, hv, false);
    camera.aspect = wv / hv;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  applySettings();

  // ---------- Приветствие ----------
  chat.sys(`Добро пожаловать на ${G.serverName}, ${profile.name}!`);
  if (G.online) chat.info(`Вы подключены к серверу. Ваш ID: ${G.playerId}. Игроков онлайн: ${G.remotes.size + 1}`);
  else chat.info('Оффлайн режим: в городе живут боты-жители. Для игры с друзьями запустите свой сервер (см. README).');
  chat.info('Помощь по командам — /help. Телефон — кнопка 📱');
  if (profile.level === 1 && !profile.benefitTaken) {
    chat.sys('[Подсказка] Зайдите в мэрию (жёлтый маркер, иконка «М») и получите пособие новичка.');
    const ch = w.pois.find((x) => x.type === 'cityhall');
    G.waypoint = { x: ch.x, z: ch.z };
  }
  setTimeout(() => chat.admin('Приятной игры! Соблюдайте правила RP. Вопросы — /report'), 6000);

  window.addEventListener('pagehide', () => gp.save());
  document.addEventListener('visibilitychange', () => { if (document.hidden) { gp.save(); engineSound(false); } });

  onLoad?.('Готово!', 1);

  // ---------- Главный цикл ----------
  const clock = new THREE.Clock();
  let fpsT = 0, fpsN = 0, mmT = 0;
  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    G.time = (G.time + dt) % 1440; // 1 сек = 1 игровая минута
    if (!gp.dead) pl.update(dt);
    else pl.updateCamera(dt);
    G.ai.update(dt);
    net?.update(dt);
    if (!net) for (const r of G.remotes.values()) r.sync(dt);
    gp.update(dt);
    // невостребованные машины без водителя (свои/рабочие) стоят на месте
    for (const v of G.vehicles) if (!v.driver && v.kind !== 'traffic' && v.kind !== 'remote' && Math.abs(v.speed) > 0.01) v.drive(dt, 0, 0, true);
    updateSky();
    updateHud();
    mmT += dt;
    if (mmT > 0.05) { mmT = 0; drawMinimap(); }
    renderer.render(scene, camera);
    fpsT += dt; fpsN++;
    if (fpsT > 1) { $('fps').textContent = `FPS ${fpsN} · ${G.online ? 'online' : 'offline'} · draw ${renderer.info.render.calls}`; fpsT = 0; fpsN = 0; }
  }
  frame();
}

function updateSky() {
  const h = G.time / 60;
  // 0 = день, 1 = ночь
  let night;
  if (h >= 7 && h <= 19) night = 0;
  else if (h > 19 && h < 21) night = (h - 19) / 2;
  else if (h > 5 && h < 7) night = 1 - (h - 5) / 2;
  else night = 1;
  const dusk = Math.max(0, 1 - Math.abs(h - 19.5) / 1.5) + Math.max(0, 1 - Math.abs(h - 6) / 1.2);
  const day = new THREE.Color('#a9c8e8'), nightC = new THREE.Color('#0b1224'), duskC = new THREE.Color('#e8906a');
  const c = day.clone().lerp(nightC, night).lerp(duskC, clamp(dusk, 0, 1) * 0.45);
  G.scene.background = c;
  G.scene.fog.color.copy(c);
  hemi.intensity = lerp(1.15, 0.35, night);
  sun.intensity = lerp(1.6, 0.15, night);
  sun.color.set(night > 0.5 ? '#8fa8ff' : dusk > 0.3 ? '#ffb27a' : '#fff4e0');
  const ang = ((h - 6) / 12) * Math.PI;
  const pl = G.player;
  sun.position.set(pl.x + Math.cos(ang) * 80, 40 + Math.abs(Math.sin(ang)) * 80, pl.z + 40);
  sun.target.position.set(pl.x, 0, pl.z);
  stars.material.opacity = night;
  stars.visible = night > 0.05;
  stars.position.set(pl.x, 0, pl.z);
  G.world.setNight(night);
}

const tick = () => new Promise((r) => setTimeout(r, 16));
