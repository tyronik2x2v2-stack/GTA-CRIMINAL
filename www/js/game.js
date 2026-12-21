// Запуск игрового мира и главный цикл.
import * as THREE from '../lib/three.module.min.js';
import { G, randi, clamp, lerp } from './state.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Vehicle } from './entities.js';
import { AI } from './ai.js';
import { Gameplay } from './gameplay.js';
import { Phone } from './phone.js';
import { Net } from './net.js';
import { initInput, on, input } from './input.js';
import { chat, initChat, openChat, rpCommands, closeChat } from './chat.js';
import { $, updateHud, drawMinimap, openBigMap, notify, dialogOpen, confirmBox, dialog } from './ui.js';
import { FACTIONS } from './factions.js';
import { sfx, engineSound, setVolume, ambience } from './audio.js';
import { openDaily, dailyLogin } from './daily.js';
import { startTutorial, updateTutorial } from './tutorial.js';
import { initPause, togglePause, pauseEscape } from './pause.js';
import { applyLayout } from './layout.js';
import { Duel } from './duel.js';
import { Weapons } from './weapons.js';
import { RP } from './rp.js';
import { Territory } from './territory.js'; // территории банд
import { Interiors } from './interiors.js'; // интерьеры зданий
import { Interact } from './interact.js'; // меню взаимодействия с игроками
import { makeHuman } from './models.js';
import { saveSettings } from './storage.js';
import { A } from './assets.js';
import { Sky } from '../lib/addons/objects/Sky.js';
import { EffectComposer } from '../lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../lib/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../lib/addons/postprocessing/OutputPass.js';

const COUNTS = {
  // Меньше фоновых сущностей — заметно ниже нагрузка на CPU и GPU.
  low: { traffic: 3, peds: 4, bots: 2 },
  medium: { traffic: 6, peds: 8, bots: 4 },
  high: { traffic: 12, peds: 16, bots: 8 },
};

let composer = null, bloom = null;
let sun, hemi, stars, sky, envDay, envNight, curEnv = null;

export async function startGame({ profile, server, settings, net: authNet, saveProfile, openSettings, onLoad }) {
  const isIOSNative = location.protocol === 'app:' || !!window.webkit?.messageHandlers?.vx;
  const renderQuality = isIOSNative && settings.graphics === 'high' ? 'medium' : settings.graphics;
  G.profile = profile;
  G.settings = settings;
  G.saveSettings = saveSettings;
  G.serverName = server.name;
  G.sfx = sfx;
  setVolume(settings.volume);
  onLoad?.('Подготовка графики...', 0.1);

  // ---------- Рендер ----------
  const renderer = new THREE.WebGLRenderer({ antialias: renderQuality === 'high' && !isIOSNative, powerPreference: isIOSNative ? 'default' : 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  $('canvas-wrap').appendChild(renderer.domElement);
  G.renderer = renderer;
  const scene = new THREE.Scene();
  G.scene = scene;
  const camera = new THREE.PerspectiveCamera(65, 1, 0.25, 4500);
  G.camera = camera;
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); G.webglLost = true; notify('Графический контекст потерян. Ожидаем восстановления…', 'err', 5000); });
  renderer.domElement.addEventListener('webglcontextrestored', () => { G.webglLost = false; renderer.setSize(window.innerWidth, window.innerHeight, false); camera.aspect = window.innerWidth / Math.max(1, window.innerHeight); camera.updateProjectionMatrix(); notify('Графика восстановлена', 'ok', 1800); });
  window.addEventListener('pageshow', () => { renderer.setSize(window.innerWidth, window.innerHeight, false); camera.aspect = window.innerWidth / Math.max(1, window.innerHeight); camera.updateProjectionMatrix(); });

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // окружение из HDR-панорам (отражения на машинах, мягкий свет)
  const pm = new THREE.PMREMGenerator(renderer);
  if (A.hdr.day) envDay = pm.fromEquirectangular(A.hdr.day).texture;
  if (A.hdr.night) envNight = pm.fromEquirectangular(A.hdr.night).texture;
  pm.dispose();
  scene.environment = envDay || null;

  hemi = new THREE.HemisphereLight('#dbe9ff', '#5a5548', 0.6);
  scene.add(hemi);
  sun = new THREE.DirectionalLight('#fff1dc', 2.6);
  const shadowRes = isIOSNative ? 512 : renderQuality === 'high' ? 2048 : renderQuality === 'low' ? 512 : 1024;
  sun.shadow.mapSize.set(shadowRes, shadowRes);
  const sc = sun.shadow.camera;
  sc.left = sc.bottom = -70; sc.right = sc.top = 70; sc.near = 1; sc.far = 400;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);
  scene.fog = new THREE.Fog('#b9cde0', 60, settings.drawDistance);
  // небо (физическая модель рассеяния)
  sky = new Sky();
  sky.scale.setScalar(4000);
  sky.material.uniforms.turbidity.value = 4;
  sky.material.uniforms.rayleigh.value = 1.2;
  sky.material.uniforms.mieCoefficient.value = 0.004;
  sky.material.uniforms.mieDirectionalG.value = 0.8;
  scene.add(sky);
  // звёзды
  const sg = new THREE.BufferGeometry();
  const sp = new Float32Array(1500 * 3);
  for (let i = 0; i < 1500; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.random() * 0.45 * Math.PI + 0.05;
    sp[i * 3] = Math.cos(a) * Math.cos(b) * 1500; sp[i * 3 + 1] = Math.sin(b) * 1500; sp[i * 3 + 2] = Math.sin(a) * Math.cos(b) * 1500;
  }
  sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#fff', size: 1.6, sizeAttenuation: false, fog: false, transparent: true }));
  scene.add(stars);

  await tick();
  onLoad?.('Генерация города...', 0.3);
  await tick();
  G.world = new World(scene, renderQuality);
  G.world.drawDistance = settings.drawDistance;
  G.world.spawnParked(Vehicle);

  // ---------- Сеть ----------
  let net = null;
  if (authNet) {
    net = authNet; G.online = true; G.mp = true; G.net = net;
  } else if (server.url) {
    onLoad?.('Подключение к серверу...', 0.55);
    net = new Net(server.url);
    const ok = await net.connect(profile);
    if (ok) { G.online = true; G.mp = true; G.net = net; }
    else { net = null; notify('Сервер недоступен — запущен оффлайн режим', 'err', 5000); }
  }
  if (!G.online) G.playerId = randi(1, 299);

  onLoad?.('Загрузка персонажа...', 0.7);
  await tick();
  const pl = new Player(profile);
  G.player = pl;
  const w = G.world;
  const hqF = profile.faction && FACTIONS[profile.faction];
  const hq0 = hqF && w.pois.find((x) => x.type === hqF.poi);
  if (hq0) { pl.x = hq0.x; pl.z = hq0.z + 4; } // сотрудник организации — у штаба
  else if (profile.house != null && w.houses[profile.house]) {
    const h = w.houses[profile.house];
    pl.x = h.x; pl.z = h.z;
  } else {
    pl.x = w.spawn.x; pl.z = w.spawn.z;
  }
  pl.ry = Math.PI; pl.camYaw = 0;

  onLoad?.('Жители выходят на улицы...', 0.85);
  await tick();
  // на онлайн-сервере в городе только живые игроки — без NPC
  G.ai = new AI(G.online ? { traffic: 0, peds: 0, bots: 0 } : COUNTS[renderQuality] || COUNTS.medium);
  const gp = new Gameplay();
  G.gp = gp;
  G.duel = new Duel(gp, net);
  G.weapons = new Weapons(gp, net);
  G.interact = new Interact(gp);
  G.rp = new RP(gp, net);
  new Territory(gp); // территории банд (G.territory)
  new Interiors(gp); // входы в здания (G.interiors)
  window.G = G; // для отладки из консоли
  if (net?.isServer) net.start();

  // ---------- Хуки ----------
  G.saveProfile = () => saveProfile(profile);
  G.onHurt = (reason) => { if (reason) notify(reason, 'err', 1500); if (settings.vibration && navigator.vibrate) navigator.vibrate(60); };
  G.rebuildPlayer = () => {
    G.scene.remove(pl.group);
    pl.carryMesh = null;
    pl.h = makeHuman(profile.skin);
    if (pl.tag) pl.h.group.add(pl.tag);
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
  on('camera', () => notify(pl.cycleCamView(), 'info', 1500));
  on('fire', () => G.weapons.fire());
  on('reload', () => G.weapons.reload());
  on('interact', () => G.interact.openNearest());
  on('inventory', () => gp.inventory());
  initPause({ gp, phone, net, settings: () => openSettings(applySettings) });
  on('menu', () => togglePause());
  on('horn', () => gp.horn());
  on('lock', () => gp.toggleLock());
  on('engine', () => gp.toggleEngine());
  on('jumpBtn', () => { input.jump = true; });
  // Escape закрывает окна даже когда ввод заблокирован
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') pauseEscape();
    if (e.key === 'Escape' && phone.isOpen) phone.close();
    if (e.key === 'Escape' && !$('bigmap').classList.contains('hidden')) { $('bigmap').classList.add('hidden'); input.enabled = true; }
    if (e.key === 'Escape') G.interact?.close();
  });

  initChat({ ...rpCommands(), ...gp.commands(), ...G.weapons.commands(), ...G.rp.commands(), settings: () => openSettings(applySettings), menu: () => togglePause(), daily: () => openDaily(), tutorial: () => startTutorial(gp, true), duel: (arg) => (arg ? G.duel.invite(Number(arg.split(' ')[0])) : G.duel.menu()), ...G.territory.commands() });

  function applySettings() {
    const s = G.settings;
    pl.applyCamView?.();
    const dpr = window.devicePixelRatio || 1;
    // iOS WKWebView: более низкий DPR и средний профиль уменьшают нагрузку GPU,
    // не давая системе выгрузить игровой web-процесс на тяжёлых сценах.
    const quality = isIOSNative && s.graphics === 'high' ? 'medium' : s.graphics;
    prMax = isIOSNative ? Math.min(dpr, 0.85)
      : quality === 'low' ? Math.min(dpr, 1) * 0.7
      : quality === 'medium' ? Math.min(dpr, 1)
      : Math.min(dpr, 1.45);
    prCur = prMax;
    const pr = prCur;
    renderer.setPixelRatio(pr);
    // свечение (bloom) — на высоком качестве
    if (quality === 'high' && !isIOSNative && !composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.5, 0.85);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
    } else if (s.graphics !== 'high' && composer) { composer.dispose(); composer = null; bloom = null; }
    composer?.setPixelRatio(Math.min(pr, 1.25));
    renderer.shadowMap.enabled = !isIOSNative && !!s.shadows;
    sun.castShadow = !isIOSNative && !!s.shadows;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    const drawDistance = isIOSNative ? Math.min(s.drawDistance, 180) : s.drawDistance;
    camera.far = Math.max(4500, drawDistance + 400);
    camera.updateProjectionMatrix();
    scene.fog.far = drawDistance;
    if (G.world) G.world.drawDistance = drawDistance;
    scene.fog.near = drawDistance * 0.25;
    setVolume(s.volume);
    $('fps').classList.toggle('hidden', !s.showFps);
    document.documentElement.style.setProperty('--joy', s.joystickSize);
    document.documentElement.style.setProperty('--btn-op', s.buttonsOpacity);
    document.documentElement.style.setProperty('--chat-size', s.chatSize);
    for (const p of [...G.peds, ...G.remotes.values()]) if (p.tag) p.tag.visible = s.nametags;
    chat.addLine('', '#000'); // перерисовать чат
    applyLayout();
    resize();
  }

  function resize() {
    const wv = window.innerWidth, hv = window.innerHeight;
    renderer.setSize(wv, hv, false);
    composer?.setSize(wv, hv);
    camera.aspect = wv / hv;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);
  let prMax = 1, prCur = 1, dynT = 0, dynN = 0;
  // динамическое разрешение: при низком FPS снижаем, при высоком — возвращаем
  G.dynRes = (dt) => {
    dynT += dt; dynN++;
    if (dynT < 2) return;
    const fps = dynN / dynT; dynT = 0; dynN = 0;
    let next = prCur;
    if (fps < 42) next = Math.max(0.5, prCur - 0.1);
    else if (fps > 56) next = Math.min(prMax, prCur + 0.04);
    if (Math.abs(next - prCur) > 0.01) {
      prCur = next;
      renderer.setPixelRatio(prCur);
      composer?.setPixelRatio(Math.min(prCur, 1.25));
      resize();
    }
  };
  applySettings();

  // ---------- Приветствие ----------
  chat.sys(`Добро пожаловать на ${G.serverName}, ${profile.name}!`);
  if (G.online) chat.info(`Вы подключены к серверу. Ваш ID: ${G.playerId}. Игроков онлайн: ${G.remotes.size + 1}`);
  else chat.info('Оффлайн режим: в городе живут боты-жители. Для игры с друзьями запустите свой сервер (см. README).');
  chat.info('Помощь — /help. Меню (выход, настройки, задания дня) — красная кнопка ☰ справа вверху.');
  chat.info('Карта · /where — ваш квартал, /route — маршрут, /tour — экскурсия. Команды для игры по ролям — /rphelp.');
  if (profile.level === 1 && !profile.benefitTaken) {
    chat.sys('[Подсказка] Зайдите в мэрию (жёлтый маркер, иконка «М») и получите пособие новичка.');
    const ch = w.pois.find((x) => x.type === 'cityhall');
    G.waypoint = { x: ch.x, z: ch.z };
  }
  setTimeout(() => chat.info('Приятной игры! Соблюдайте правила RP. Вопрос администрации — /report'), 6000);

  dailyLogin();
  // обучение для новичка (первый вход новым персонажем)
  if (!profile.tut && (profile.level || 1) <= 1 && (profile.playedMin || 0) < 20) setTimeout(() => startTutorial(gp), 2500);
  else setTimeout(() => chooseSpawn(profile, pl, w), 400);
  window.addEventListener('pagehide', () => gp.save());
  document.addEventListener('visibilitychange', () => { if (document.hidden) { gp.save(); engineSound(false); ambience(false); } });

  onLoad?.('Готово!', 1);

  // ---------- Главный цикл ----------
  const clock = new THREE.Clock();
  let fpsT = 0, fpsN = 0, mmT = 0;
  // Фоновые подсистемы работают с подходящей частотой, а не повторяют
  // одинаковые расчёты на каждом кадре рендера.
  const aiStep = renderQuality === 'low' ? 1 / 20 : 1 / 30;
  let aiAcc = 0, worldAcc = 0, skyAcc = 0, hudAcc = 0, mapAcc = 0, interiorAcc = 0;
  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05);
    G.time = (G.time + dt) % 1440; // 1 сек = 1 игровая минута
    if (!gp.dead) pl.update(dt);
    else pl.updateCamera(dt);
    aiAcc += dt;
    if (aiAcc >= aiStep) {
      const simDt = Math.min(aiAcc, 0.1);
      aiAcc = 0;
      G.ai.update(simDt);
    }
    net?.update(dt);
    if (!net) for (const r of G.remotes.values()) r.sync(dt);
    gp.update(dt);
    updateTutorial(dt);
    G.duel.update(dt);
    G.interact.update(dt);
    G.weapons.update(dt);
    G.territory.update(dt);
    ambience(true, { dt, night: G.time < 330 || G.time > 1290, inCar: !!pl.vehicle });
    worldAcc += dt;
    if (worldAcc >= 0.05) {
      const worldDt = Math.min(worldAcc, 0.15);
      worldAcc = 0;
      G.world.update(worldDt, pl.x, pl.z);
    }
    // Двери анимируются у всех машин, даже если автомобиль стоит.
    for (const v of G.vehicles) {
      v.updateDoor?.(dt);
      if (!v.driver && v.kind !== 'traffic' && v.kind !== 'remote' && Math.abs(v.speed) > 0.01) v.drive(dt, 0, 0, true);
    }
    skyAcc += dt;
    if (skyAcc >= 0.1) {
      const skyDt = Math.min(skyAcc, 0.25);
      skyAcc = 0;
      updateSky(skyDt);
    }
    interiorAcc += dt;
    if (interiorAcc >= 1 / 15) {
      const interiorDt = Math.min(interiorAcc, 0.12);
      interiorAcc = 0;
      G.interiors.frame(interiorDt);
    }
    hudAcc += dt;
    if (hudAcc >= 0.1) { hudAcc = 0; updateHud(); }
    mapAcc += dt;
    if (mapAcc >= 0.12) { mapAcc = 0; drawMinimap(); }
    G.dynRes(dt);
    if (composer) composer.render(); else renderer.render(scene, camera);
    fpsT += dt; fpsN++;
    if (fpsT > 1) { $('fps').textContent = `FPS ${fpsN} · ${G.online ? 'online' : 'offline'} · draw ${renderer.info.render.calls}`; fpsT = 0; fpsN = 0; }
  }
  frame();
}

// выбор места появления (как на RP-серверах): последнее место, дом, штаб организации, вокзал, мэрия
// выбор места появления: штаб своей организации и свой дом; без них — только вокзал
async function chooseSpawn(profile, pl, w) {
  const opts = [];
  const add = (label, x, z, right = '') => Number.isFinite(x) && Number.isFinite(z) && opts.push({ label, x, z, right });
  const F = profile.faction && FACTIONS[profile.faction];
  const hq = F && w.pois.find((x) => x.type === F.poi);
  if (hq) add('🏢 ' + F.name, hq.x, hq.z + 4, 'штаб');
  if (profile.house != null && w.houses[profile.house]) { const h = w.houses[profile.house]; add('🏠 Мой дом', h.x, h.z); }
  if (!opts.length) add('🚉 Вокзал', w.spawn.x, w.spawn.z);
  let o = opts[0];
  if (opts.length > 1) {
    const r = await dialog({ title: 'Где появиться?', text: 'Выберите место появления персонажа', items: opts, ok: 'Появиться', cancel: '' });
    o = opts[r?.ok ? r.index : 0] || opts[0];
  }
  if (pl.vehicle || G.gp?.dead || G.gp?.arrested || G.interior) return;
  pl.x = o.x; pl.z = o.z;
  if (opts.length > 1 || hq) notify('Вы появились: ' + o.label.replace(/^\S+ /, ''), 'info');
}

const _sunDir = new THREE.Vector3();
const C = (c) => new THREE.Color(c);
const FOG_DAY = C('#c3d3e2'), FOG_NIGHT = C('#0a1020'), FOG_DUSK = C('#ffad79');
const SUN_DAY = C('#fff0da'), SUN_DUSK = C('#ff9856'), MOON = C('#8fa8ff');
let lightT = 0;

function updateSky(elapsed = 1 / 60) {
  const h = G.time / 60;
  // 0 = день, 1 = ночь
  let night;
  if (h >= 7 && h <= 19) night = 0;
  else if (h > 19 && h < 21) night = (h - 19) / 2;
  else if (h > 5 && h < 7) night = 1 - (h - 5) / 2;
  else night = 1;
  const dusk = clamp(Math.max(0, 1 - Math.abs(h - 19.5) / 3.5) + Math.max(0, 1 - Math.abs(h - 6) / 2.5), 0, 1);
  // солнце: восход 6:00, закат 20:00
  const ang = ((h - 6) / 14) * Math.PI;
  const elev = Math.sin(ang);
  _sunDir.set(Math.cos(ang) * 0.8, Math.max(elev, -0.3), 0.45).normalize();
  sky.material.uniforms.sunPosition.value.copy(_sunDir);
  sky.visible = night < 0.97;
  renderer().toneMappingExposure = lerp(0.85, 0.55, night);
  const fogC = FOG_DAY.clone().lerp(FOG_NIGHT, night).lerp(FOG_DUSK, dusk * 0.83 * (1 - night));
  G.scene.fog.color.copy(fogC);
  G.scene.background = fogC;
  const env = night > 0.6 && envNight ? envNight : envDay;
  if (env !== curEnv) { G.scene.environment = env; curEnv = env; }
  G.scene.environmentIntensity = night > 0.6 ? lerp(0.6, 1.2, (night - 0.6) / 0.4) : lerp(1, 0.3, night / 0.6);
  hemi.intensity = lerp(0.6, 0.25, night);
  hemi.color.set(night > 0.5 ? '#6a7cb0' : '#dbe9ff');
  sun.intensity = lerp(2.8, 0.25, night) * (elev > 0.05 || night > 0.5 ? 1 : 0.4);
  sun.color.copy(SUN_DAY).lerp(SUN_DUSK, dusk).lerp(MOON, night);
  sky.material.uniforms.turbidity.value = 4 + dusk * 5;
  // ночью «солнце» — это луна сверху
  const pl = G.player;
  const L = night > 0.5 ? _sunDir.set(-0.3, 1, 0.4).normalize() : _sunDir;
  sun.position.set(pl.x + L.x * 150, Math.max(30, L.y * 150), pl.z + L.z * 150);
  sun.target.position.set(pl.x, 0, pl.z);
  if (bloom) { bloom.strength = lerp(0.12, 0.9, night); bloom.threshold = lerp(0.92, 0.6, night); }
  stars.material.opacity = night;
  stars.visible = night > 0.05;
  stars.position.set(pl.x, 0, pl.z);
  G.world.setNight(night);
  // фары, стоп-сигналы и мигалки
  lightT += elapsed;
  for (const m of A.lightMats) {
    const n = m.name;
    if (m.userData.base == null) m.userData.base = m.emissiveIntensity;
    if (/HeadLight/.test(n)) m.emissiveIntensity = lerp(1, 12, night);
    else if (/TailLight/.test(n)) m.emissiveIntensity = lerp(1, 5, night);
    else if (/TaxiSign/.test(n)) m.emissiveIntensity = lerp(1, 4, night);
  }
}
const renderer = () => G.renderer;

const tick = () => new Promise((r) => setTimeout(r, 16));
