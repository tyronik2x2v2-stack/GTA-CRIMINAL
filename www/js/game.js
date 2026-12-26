// Запуск игрового мира и главный цикл.
import * as THREE from '../lib/three.module.min.js';
import { G, randi, clamp, lerp } from './state.js';
import { World } from './world.js';
import { Traffic } from './traffic.js';
import { TaxiService } from './taxi.js';
import { farCars } from './carfar.js';
import { Pace, setPlain, tooSlow } from './lite.js';
import { Sharpness, carSamples, leanScene, warmShaders } from './lean.js';
import { gunPicSoon } from './gunpics.js';
import { GtaWorld } from './gtasa-world.js';
import { useZones } from './zones.js';
import { Player } from './player.js';
import { Vehicle, beginVehicleFrame } from './entities.js';
import { AI } from './ai.js';
import { Trains, idleCrafts, special } from './crafts.js';
import { Gameplay } from './gameplay.js';
import { Phone } from './phone.js';
import { Net } from './net.js';
import { rememberLost, takeBackPos } from './connlost.js';
import { Services } from './services.js';
import { initInput, on, input } from './input.js';
import { chat, initChat, openChat, rpCommands, closeChat } from './chat.js';
import { $, updateHud, drawMinimap, openBigMap, notify, dialogOpen, confirmBox, dialog } from './ui.js';
import { FACTIONS } from './factions.js';
import { sfx, engineSound, setVolume, ambience } from './audio.js';
import { FX } from './fx.js';
import { updateGtaSound, muteWorld } from './gtasound.js';
import { watchInGame, isNative } from './updater.js';
import { askDeepCheck } from './launcher.js';
import { gtaNeed, gtaDownload, packBytes } from './gtafiles.js';
import { loadSky, skyColors, updateWeather, weather } from './gtasky.js';
import { roadWeather, updateRoad, roadNews } from './roadgrip.js';
import { newYear } from './newyear.js';
import { holiday } from './holiday.js';
import { openDaily, dailyLogin } from './daily.js';
import { donate } from './donate.js';
import { city } from './city.js';
import './market.js';
import './family.js';
import { voice } from './voice.js';
import { startTutorial, updateTutorial } from './tutorial.js';
import { initPause, togglePause, pauseEscape } from './pause.js';
import { applyLayout } from './layout.js';
import { Duel } from './duel.js';
import { Weapons } from './weapons.js';
import { RP } from './rp.js';
import { Territory } from './territory.js'; // территории банд
import { Interiors } from './interiors.js'; // интерьеры зданий
import { Interact } from './interact.js'; // меню взаимодействия с игроками
import { saveSettings, getRemember, setRemember } from './storage.js';
import { A, loadCity, trimChars, charsInScene } from './assets.js';
import { explain, kindOf } from './errors.js';
import { Sky } from '../lib/addons/objects/Sky.js';
import { EffectComposer } from '../lib/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '../lib/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from '../lib/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '../lib/addons/postprocessing/OutputPass.js';

const COUNTS = {
  low: { traffic: 6, peds: 7, bots: 6 },
  medium: { traffic: 10, peds: 13, bots: 9 },
  high: { traffic: 20, peds: 28, bots: 16 },
};

let composer = null, bloom = null;
let sun, hemi, stars, sky, envDay, envNight, curEnv = null;

export async function startGame({ profile, server, settings, net: authNet, saveProfile, openSettings, onLoad }) {
  G.profile = profile;
  G.settings = settings;
  G.saveSettings = saveSettings;
  G.serverName = server.name;
  G.sfx = sfx;
  setVolume(settings.volume);
  onLoad?.('Подготовка графики...', 0.1);

  // ---------- Рендер ----------
  const renderer = new THREE.WebGLRenderer({ antialias: settings.graphics === 'high', powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.debug.checkShaderErrors = false; // проверка каждого шейдера останавливала загрузку до конца его сборки
  $('canvas-wrap').appendChild(renderer.domElement);
  G.renderer = renderer;
  const scene = leanScene(new THREE.Scene());
  G.scene = scene;
  const camera = new THREE.PerspectiveCamera(65, 1, 0.25, 4500);
  G.camera = camera;
  renderer.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); G.webglLost = true; notify('Графический контекст потерян. Ожидаем восстановления…', 'err', 5000); });
  // Видеопамять пуста, а копий карты и моделей в оперативной памяти нет: сохраняем игру и открываем её заново
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    try { G.gp?.save(); sessionStorage.setItem('vx_lobby_notice', 'Система забрала видеопамять, пока игра была свёрнута или занята. Прогресс сохранён, нажмите «Играть».'); } catch { /* без сообщения */ }
    setTimeout(() => location.reload(), 300);
  });
  window.addEventListener('pageshow', () => { const w = window.innerWidth, h = window.innerHeight, q = renderer.getSize(new THREE.Vector2()); if (q.x !== w || q.y !== h) renderer.setSize(w, h, false); camera.aspect = window.innerWidth / Math.max(1, window.innerHeight); camera.updateProjectionMatrix(); });

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  // окружение из HDR-панорам (отражения на машинах, мягкий свет)
  const pm = new THREE.PMREMGenerator(renderer);
  if (A.hdr.day) envDay = pm.fromEquirectangular(A.hdr.day).texture;
  if (A.hdr.night) envNight = pm.fromEquirectangular(A.hdr.night).texture;
  for (const k of ['day', 'night']) { A.hdr[k]?.dispose(); A.hdr[k] = null; } // дальше нужна только готовая карта отражений
  pm.dispose();
  scene.environment = envDay || null;

  hemi = new THREE.HemisphereLight('#dbe9ff', '#5a5548', 0.6);
  scene.add(hemi);
  sun = new THREE.DirectionalLight('#fff1dc', 2.6);
  const shadowRes = settings.graphics === 'high' ? 2048 : 1024;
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
  onLoad?.('Загрузка карты...', 0.3);
  await tick();
  // Карта GTA San Andreas — из приватного локального пакета www/assets/gtasa/. Без пакета — встроенный город.
  // «Русская зима»: скачанная карта России (паки dir=gtaru в IndexedDB); любая неудача — встроенный город, вход не блокируется.
  let mapError = null;
  if (server?.ru || G.ruWorld) G.ruWorld = true; // второй сервер «Русская зима»
  if (G.ruWorld) {
    try {
      if (await gtaNeed('gtaru') > 0) {
        onLoad?.('Скачивание карты России...', 0.32);
        await gtaDownload((f) => onLoad?.('Скачивание карты России... ' + Math.round(f * 100) + '%', 0.32 + f * 0.15), 'gtaru', 'gtaru/');
      }
      G.world = await GtaWorld.open(renderer, scene, settings, (name) => packBytes('gtaru/' + name)).catch((e) => { console.error('[RU map]', e); mapError = e; return null; });
    } catch (e) { console.error('[RU map]', e); mapError = e; G.world = null; }
  } else G.world = await GtaWorld.open(renderer, scene, settings).catch((e) => { console.error('[GTA SA]', e); mapError = e; return null; });
  useZones(G.world ? 'sa' : 'v');
  if (!G.world) await loadCity((k) => onLoad?.('Загрузка города...', 0.3 + k * 0.2), renderer);
  if (!G.world) { G.world = new World(scene, settings.graphics); G.world.drawDistance = settings.drawDistance; }
  new TaxiService(); // такси на своей машине: шашка на крыше и заказы в телефоне
  G.world.traffic = new Traffic(); G.traffic = G.world.traffic; G.traffic.init(); // светофоры и штрафы за проезд на красный
  G.world.spawnParked(Vehicle);
  if (G.world.gta) await loadSky();
  if (G.world.gta && A.fleet?.size) G.trains = new Trains(G.world.map.m.rails, Vehicle);

  // ---------- Сеть ----------
  let net = null;
  if (authNet) {
    net = authNet; G.online = true; G.mp = true; G.net = net;
  } else if (server.url) {
    onLoad?.('Подключение к серверу...', 0.55);
    net = new Net(server.url);
    net.onForcedExit = ({ message, lost }) => {
      try {
        if (lost) rememberLost({ server: server.id, name: profile.name, token: '' });
        else sessionStorage.setItem('vx_lobby_notice', message || 'Сетевой сеанс завершён.');
      } catch {}
      location.reload();
    };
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
  if (hq0) { pl.x = hq0.x; pl.z = hq0.z + (w.gta ? 0 : 4); } // сотрудник организации — у штаба
  else if (profile.house != null && w.houses[profile.house]) {
    const h = w.houses[profile.house];
    pl.x = h.x; pl.z = h.z;
  } else {
    pl.x = w.spawn.x; pl.z = w.spawn.z;
  }
  // вернулись в игру после обрыва связи — ставим игрока туда же, где его застал обрыв
  const back = takeBackPos();
  if (back && back.map === (w.gta ? 'sa' : 'v')) { pl.x = back.x; pl.z = back.z; }
  if (w.gta) {
    onLoad?.('Загрузка района...', 0.75);
    const y = w.resolveY(pl.x, pl.z); await w.map.preload(pl.x, y, pl.z, 25000);
    pl.y = w.resolveY(pl.x, pl.z); pl.sync(0);
  }
  pl.ry = Math.PI; pl.camYaw = 0;

  onLoad?.('Жители выходят на улицы...', 0.85);
  await tick();
  // на онлайн-сервере в городе только живые игроки — без NPC
  G.ai = new AI(G.online ? { traffic: 0, peds: 0, bots: 0 } : COUNTS[settings.graphics] || COUNTS.medium);
  const gp = new Gameplay();
  G.gp = gp;
  new Services(gp); // услуги между игроками: механик, медик, адвокат (G.svc)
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
    pl.setSkin(profile.skin);
  };
  // ник сменён на сервере: запомненный вход и переподключение — уже с новым
  G.onNick = (name) => { const r = getRemember(server.id); if (r) setRemember(server.id, { ...r, name }); try { localStorage.setItem('crp_last_account', JSON.stringify({ server: server.id, name })); } catch { /* */ } if (net?.reauth) net.reauth.name = name; };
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
  on('donate', () => donate.open());
  on('phone', () => phone.toggle());
  on('map', () => openBigMap());
  on('camera', () => notify(pl.cycleCamView(), 'info', 1500));
  on('fire', () => G.weapons.fire()); on('snow', () => G.holiday.snowball());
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

  initChat({ ...rpCommands(), ...gp.commands(), ...G.weapons.commands(), ...G.rp.commands(), ...G.svc.commands(), settings: () => openSettings(applySettings), menu: () => togglePause(), daily: () => openDaily(), tutorial: () => startTutorial(gp, true), duel: (arg) => (arg ? G.duel.invite(Number(arg.split(' ')[0])) : G.duel.menu()), ...G.territory.commands() });

  function applySettings() {
    const s = G.settings;
    pl.applyCamView?.();
    const dpr = window.devicePixelRatio || 1;
    // телефоны с dpr 3 рисуют в 9 раз больше пикселей — ограничиваем
    prMax = s.graphics === 'low' ? Math.min(dpr, 1) * 0.7 : s.graphics === 'medium' ? Math.min(dpr, 1) : Math.min(dpr, 1.6);
    dyn.reset(prMax, clamp(430 / Math.max(1, window.innerHeight), 0.4, 0.55)); // на большом экране слабому ПК можно спуститься ниже
    prCur = prMax;
    const pr = prCur;
    setPlain(s.graphics !== 'high'); // размытие под кнопками — только на высокой графике и быстром устройстве
    // свечение (bloom) — на высоком качестве
    if (s.graphics === 'high' && !composer) {
      composer = new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene, camera));
      bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.5, 0.85);
      composer.addPass(bloom);
      composer.addPass(new OutputPass());
    } else if (s.graphics !== 'high' && composer) { composer.dispose(); composer = null; bloom = null; }
    composer?.setPixelRatio(Math.min(pr, 1.5));
    renderer.shadowMap.enabled = !!s.shadows;
    sun.castShadow = !!s.shadows;
    scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; });
    camera.far = Math.max(4500, s.drawDistance + 400);
    camera.updateProjectionMatrix();
    scene.fog.far = s.drawDistance;
    if (G.world.gta) { G.world.apply(s); scene.fog.far = G.world.fogFar; } else G.world.drawDistance = s.drawDistance;
    scene.fog.near = scene.fog.far * 0.25; G.fogBase = scene.fog.far;
    setVolume(s.volume); voice.apply();
    $('fps').classList.toggle('hidden', !s.showFps);
    document.documentElement.style.setProperty('--joy', s.joystickSize);
    document.documentElement.style.setProperty('--btn-op', s.buttonsOpacity);
    document.documentElement.style.setProperty('--chat-size', s.chatSize);
    for (const p of [...G.peds, ...G.remotes.values()]) if (p.tag) p.tag.visible = s.nametags;
    chat.addLine('', '#000'); // перерисовать чат
    applyLayout();
    resize();
  }

  // размер и чёткость ставим одним разом: каждая смена заново выделяет память кадра
  function resize(pr = prCur) {
    const wv = window.innerWidth, hv = window.innerHeight;
    renderer.setDrawingBufferSize(wv, hv, pr);
    composer?.setSize(wv, hv);
    camera.aspect = wv / hv;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', () => resize(G.stage ? Math.min(window.devicePixelRatio || 1, 2) : prCur));
  let prMax = 1, prCur = 1; const dyn = new Sharpness();
  // динамическое разрешение: при низком FPS снижаем, при высоком — возвращаем
  const pace = new Pace(4000, 4);
  G.dynRes = (ms) => {
    if (G.stage) return;
    if (pace.tick(ms)) tooSlow();
    const next = dyn.frame(ms); if (!next) return;
    prCur = next; composer?.setPixelRatio(Math.min(prCur, 1.5)); resize();
  };
  // подиум (донат, автосалон): мир не рисуется, поэтому модель показываем чётко на любой графике
  G.sharp = (on) => resize(on ? Math.min(window.devicePixelRatio || 1, 2) : prCur);
  applySettings();
  onLoad?.('Подготовка изображения...', 0.93);
  await tick(); updateSky(); gunPicSoon('pistol'); /* шейдер картинок оружия — тоже заранее */ G.warmed = carSamples(Object.values(A.cars).map((c) => c?.scene)); G.warm = await warmShaders(renderer, scene, camera, composer?.renderTarget1, 8000, G.warmed);

  // ---------- Приветствие ----------
  chat.sys(`Добро пожаловать на ${G.serverName}, ${profile.name}!`);
  if (G.online) chat.info(`Вы подключены к серверу. Ваш ID: ${G.playerId}. Игроков онлайн: ${G.remotes.size + 1}`);
  else chat.info('Оффлайн режим: в городе живут боты-жители. Для игры с друзьями запустите свой сервер (см. README).');
  chat.info('Помощь — /help. Меню (выход, настройки, задания дня) — красная кнопка ☰ справа вверху.');
  if (!G.nb.srv) G.nb.set(null);
  if (profile.level === 1 && !profile.benefitTaken && !G.nb.step) {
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
  watchInGame(() => gp.save(), (on) => { input.enabled = !on; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { gp.save(); engineSound(false); muteWorld(true); ambience(false); } });

  onLoad?.('Готово!', 1);
  if (mapError) {
    const spoiled = isNative() && ['data', 'missing'].includes(kindOf(mapError));
    if (spoiled) askDeepCheck();
    const text = 'Карта GTA San Andreas не открылась: ' + explain(mapError) + '. Пока открыт встроенный город.' + (spoiled ? ' Выйдите в меню: файлы карты будут проверены и восстановлены.' : '');
    chat.err(text); setTimeout(() => notify(text, 'err', 12000), 3500); // после приветственных уведомлений, иначе они его вытеснят
  }
  setInterval(() => trimChars(charsInScene()), 15000); // модели, которых давно нет рядом

  // ---------- Главный цикл ----------
  const clock = new THREE.Clock();
  let fpsT = 0, fpsN = 0, mmT = 0, skyUpdateT = 0, lastT = performance.now();
  function frame() {
    requestAnimationFrame(frame);
    const now = performance.now(), real = now - lastT, dt = Math.min(clock.getDelta(), 0.05); lastT = now;
    beginVehicleFrame();
    // Онлайн: время и погода серверные, одни для всех (приходят раз в 2 секунды).
    // Без связи с сервером (оффлайн) время идёт локально, как раньше.
    if (G.serverWorld && Date.now() - G.serverWorld.at < 15000) {
      G.time = G.serverWorld.mins % 1440;
      if (G.serverWorld.w) weather.force = G.serverWorld.w;
    } else {
      if (G.serverWorld && weather.force === G.serverWorld.w) weather.force = null;
      G.time = (G.time + dt) % 1440; // 1 сек = 1 игровая минута
    }
    if (!gp.dead) pl.update(dt);
    else pl.updateCamera(dt);
    G.ai.update(dt);
    net?.update(dt);
    if (net && real > 4000) net.checkAlive(); // игра залагала — проверяем, жива ли связь
    if (!net) for (const r of G.remotes.values()) r.sync(dt);
    gp.update(dt);
    updateTutorial(dt);
    G.duel.update(dt);
    G.interact.update(dt);
    G.weapons.update(dt);
    G.territory.update(dt);
    updateWeather(dt); newYear.update(dt); holiday.update(dt); G.nb.update(dt); G.fun.update(dt); G.bag.update(dt); updateGtaSound(dt);
    // Дорога: сколько сейчас дождя и снега — и насколько скользкий асфальт. Если дорога только что
    // стала скользкой или высохла, говорим об этом игроку один раз, а не каждый кадр.
    roadWeather(weather.rain, weather.snow, weather.storm);
    const roadKind = updateRoad(dt);
    if (roadKind && pl.vehicle) { const n = roadNews(roadKind); if (n) notify(n[0], n[1], 5000); }
    ambience(true, { dt, night: G.time < 330 || G.time > 1290, inCar: !!pl.vehicle });
    G.traffic.update(dt);
    G.world.update(dt, pl.x, pl.z);
    // невостребованные машины без водителя (свои/рабочие) стоят на месте
    for (const v of G.vehicles) if (!v.driver && v.kind !== 'traffic' && v.kind !== 'remote' && !special(v) && v.awake() && !(FX.ready && FX.movers.has(v))) v.drive(dt, 0, 0, true);
    idleCrafts(dt); G.trains?.update(dt); farCars();
    // Освещение и небо меняются медленно — обновляем их 6 раз/сек вместо каждого кадра.
    skyUpdateT += dt;
    if (skyUpdateT >= 0.16) {
      updateSky();
      skyUpdateT %= 0.16;
    }
    G.interiors.frame(dt);
    updateHud();
    mmT += dt;
    if (mmT > 0.08) { mmT = 0; drawMinimap(); }
    G.dynRes(real);
    if (!G.webglLost) { if (G.stage) G.stage.render(dt); else if (composer) composer.render(); else renderer.render(scene, camera); }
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
  if (hq) add('🏢 ' + F.name, hq.x, hq.z + (w.gta ? 0 : 4), 'штаб');
  if (profile.house != null && w.houses[profile.house]) { const h = w.houses[profile.house]; add('🏠 Мой дом', h.x, h.z); }
  if (w.gta) { // большая карта: последнее место и главные точки городов
    const p = profile.pos; if (p?.map === 'sa' && Number.isFinite(p.y) && p.y > -200 && !(profile.jailT > 0)) { w.addHint(p); add('📍 Последнее место', p.x, p.z, w.zoneName(p.x, p.z) || ''); }
    for (const [label, s] of w.spawns) add(label, s.x, s.z);
  } else if (!opts.length) add('🚉 Вокзал', w.spawn.x, w.spawn.z);
  let o = opts[0];
  if (opts.length > 1) {
    const r = await dialog({ title: 'Где появиться?', text: 'Выберите место появления персонажа', items: opts, ok: 'Появиться', cancel: '' });
    o = opts[r?.ok ? r.index : 0] || opts[0];
  }
  if (pl.vehicle || G.gp?.dead || G.gp?.arrested || G.interior) return;
  if (w.gta && Math.hypot(o.x - pl.x, o.z - pl.z) > 60) await w.travel(o.x, o.z);
  else { pl.x = o.x; pl.z = o.z; }
  if (opts.length > 1 || hq) notify('Вы появились: ' + o.label.replace(/^\S+ /, ''), 'info');
}

const _sunDir = new THREE.Vector3();
const C = (c) => new THREE.Color(c);
const sunDay = C('#fff1dc'), sunset = C('#ff995c'), moon = C('#8fa8ff');
const skyDay = C('#deedff'), skyNight = C('#6a7cb0'), twilight = C('#ffcfb1');
const FOG_DAY = C('#c3d3e2'), FOG_NIGHT = C('#0a1020'), FOG_DUSK = C('#d9a080');
let lightT = 0;

const moonGta = new THREE.Color('#8fa3cc');
function updateSky() {
  const h = G.time / 60;
  // 0 = день, 1 = ночь
  let night;
  if (h >= 7 && h <= 19) night = 0;
  else if (h > 19 && h < 21) night = (h - 19) / 2;
  else if (h > 5 && h < 7) night = 1 - (h - 5) / 2;
  else night = 1;
  const dusk = clamp(Math.max(0, 1 - Math.abs(h - 19.5) / 1.5) + Math.max(0, 1 - Math.abs(h - 6) / 1.2), 0, 1);
  // солнце: восход 6:00, закат 20:00
  const ang = ((h - 6) / 14) * Math.PI;
  const elev = Math.sin(ang);
  _sunDir.set(Math.cos(ang) * 0.8, Math.max(elev, -0.3), 0.45).normalize();
  sky.material.uniforms.sunPosition.value.copy(_sunDir);
  sky.visible = night < 0.97;
  renderer().toneMappingExposure = lerp(0.85, 0.55, night);
  const fogC = FOG_DAY.clone().lerp(FOG_NIGHT, night).lerp(FOG_DUSK, dusk * 0.65 * (1 - night));
  const wx = skyColors(h, night, night > 0.5 ? _moonDir : _sunDir);
  if (wx) { // небо и туман GTA SA: цвета уже экранные
    fogC.setRGB(wx.bot[0], wx.bot[1], wx.bot[2], composer ? THREE.LinearSRGBColorSpace : THREE.SRGBColorSpace); sky.visible = false; const far = G.fogBase || (G.fogBase = G.scene.fog.far);
    G.scene.fog.far = far * weather.far; G.scene.fog.near = G.scene.fog.far * lerp(0.25, 0.02, 1 - weather.far);
  }
  G.scene.fog.color.copy(fogC);
  G.scene.background = fogC;
  const env = night > 0.6 && envNight ? envNight : envDay;
  if (env !== curEnv) { G.scene.environment = env; curEnv = env; }
  G.scene.environmentIntensity = night > 0.6 ? lerp(0.6, 1.2, (night - 0.6) / 0.4) : lerp(1, 0.3, night / 0.6);
  hemi.intensity = lerp(0.6, G.world?.gta ? 4.5 : 0.25, night); // на карте GTA SA ночью нет уличных источников — иначе люди и машины чёрные
  hemi.color.copy(skyDay).lerp(twilight, dusk * 0.45).lerp(G.world?.gta ? moonGta : skyNight, night);
  sun.intensity = lerp(0.25, 2.8, THREE.MathUtils.smoothstep(elev, -0.08, 0.19) * (1 - night));
  if (wx) { sun.intensity *= 1 - weather.dark * 0.8; hemi.intensity += weather.dark * 0.25 * (1 - night) + (weather.flash || 0) * 3; }
  sun.color.copy(sunDay).lerp(sunset, dusk).lerp(moon, night);
  // ночью «солнце» — это луна сверху
  const pl = G.player, gta = G.world.gta, sy = gta ? pl.y : 0;
  const L = night > 0.5 ? _sunDir.set(-0.3, 1, 0.4).normalize() : _sunDir;
  sun.position.set(pl.x + L.x * 150, Math.max(30, L.y * 150) + sy, pl.z + L.z * 150);
  sun.target.position.set(pl.x, sy, pl.z);
  if (bloom) { bloom.strength = lerp(0.12, 0.9, night); bloom.threshold = lerp(0.92, 0.6, night); }
  stars.material.opacity = wx ? clamp(night * 2.5 - 1.5, 0, 1) * (1 - weather.dark) : night;
  stars.visible = night > 0.05;
  stars.position.set(pl.x, sy, pl.z);
  if (gta) { sky.position.set(pl.x, 0, pl.z); G.world.map.light(night, dusk, h, fogC, L, wx && { amb: wx.amb, dark: weather.dark, sand: weather.sand, flash: weather.flash || 0 }); G.world.map.u.uPost.value = composer ? renderer().toneMappingExposure : 0; }
  G.world.setNight(night);
  // фары, стоп-сигналы и мигалки
  lightT += 1 / 60;
  for (const m of A.lightMats) {
    const n = m.name;
    if (m.userData.base == null) m.userData.base = m.emissiveIntensity;
    if (/HeadLight/.test(n)) m.emissiveIntensity = lerp(1, 12, night);
    else if (/TailLight/.test(n)) m.emissiveIntensity = lerp(1, 5, night);
    else if (/TaxiSign/.test(n)) m.emissiveIntensity = lerp(1, 4, night);
  }
}
const _moonDir = new THREE.Vector3(-0.45, 0.5, -0.74).normalize();
const renderer = () => G.renderer;

const tick = () => new Promise((r) => setTimeout(r, 16));
