// Загрузка 3D-ресурсов (GLB-модели, текстуры, HDR) и создание экземпляров.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { gradeTexture, compactDevice } from './textures.js';
import { G } from './state.js';
import { kindOf, GameError } from './errors.js';
import { GLTFLoader } from '../lib/addons/loaders/GLTFLoader.js';
import { RGBELoader } from '../lib/addons/loaders/RGBELoader.js';
import { loadGtaAnims, setRig, dropRig } from './gtaanim.js';
import { RESIDENTS } from './population.js';
import { CAR_MODELS } from './models.js'; // только во время работы: модули ссылаются друг на друга
import * as SkeletonUtils from '../lib/addons/utils/SkeletonUtils.js';

export const A = { chars: {}, clips: {}, cars: {}, city: {}, tex: {}, hdr: {}, lightMats: new Set() };

// Персонажи. Раскрытые текстуры одной модели — до 18 МБ, всех тридцати семи — 576 МБ: на iPhone и Android этого хватает,
// чтобы система закрыла страницу игры при свободной памяти устройства. Поэтому на старте читаются только нужные модели,
// остальные — когда персонаж появился рядом, а давно не нужные выгружаются.
const CHARS = ['man', 'woman', 'police', 'bomzh', 'cop', 'gang_north', 'gang_south', 'medic', 'fbi', 'army', 'mafia', 'reporter', 'gov', 'gang_east', 'fire', 'civ_hoodie', 'civ_suit', 'civ_sport', 'civ_worker', 'civ_leather', 'civ_street', 'civ_track', 'civ_biz', 'civ_plaid', 'civ_flannel', 'w_student', 'w_business', 'w_fashion', 'w_surfer', 'w_homeless', 'civ_bomber', 'civ_trackjkt', 'civ_denim', 'civ_polo', 'civ_summer', 'civ_dandy', 'civ_brownleather'];
// сколько моделей: прохожих на старте, всего в памяти
export const CHAR_BUDGET = { low: { civil: 3, total: 11 }, medium: { civil: 6, total: 18 }, high: { civil: 22, total: 37 } };
const budget = () => CHAR_BUDGET[G.settings?.graphics] || CHAR_BUDGET.medium;
const CARS = ['sedan', 'hatch', 'suv', 'muscle', 'van', 'scooter', 'sport', 'taxi', 'police', 'pickup', 'lux', 'moto', 'm5f90', 'humvee'];
// модели и текстуры встроенного города: с картой GTA San Andreas не нужны и не читаются
const CITY = ['props', 'building_nyc', 'building_japanese', 'car_black'];
const BIG_CITY = ['building_nyc', 'building_japanese', 'car_black'];

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function loadRetry(load, url) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await load(attempt ? url + (url.includes('?') ? '&' : '?') + 'retry=' + attempt : url);
    } catch (e) {
      lastError = e;
      const k = kindOf(e); if (k === 'missing' || k === 'memory') break; // повтор не поможет, а память займёт
      if (attempt < 2) await wait(500 * (attempt + 1));
    }
  }
  throw lastError;
}
// Ограниченная параллельность защищает загрузку на нестабильной сети и не раскрывает много картинок разом
async function runJobs(jobs, onProgress, step) {
  const failedUrls = [], queue = [...jobs]; let done = 0, error = null;
  const memory = typeof navigator !== 'undefined' ? Number(navigator.deviceMemory) || 4 : 4;
  const cores = typeof navigator !== 'undefined' ? Number(navigator.hardwareConcurrency) || 4 : 4;
  const concurrency = memory <= 2 ? 1 : memory <= 4 || cores <= 4 ? 2 : 4;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (queue.length) {
      const job = queue.shift(), url = job[1];
      try { await step(job); } catch (e) { failedUrls.push(url); error ||= e; console.warn('Не загружен ресурс', url, kindOf(e), e); }
      done++; onProgress?.(done / jobs.length, url);
    }
  }));
  if (failedUrls.length) console.warn('Не удалось загрузить ресурсов:', failedUrls.length, 'из', jobs.length, failedUrls);
  return { failed: failedUrls.length, total: jobs.length, failedUrls, error };
}

// ---------- картинки моделей ----------
const SLOTS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap', 'specularIntensityMap', 'specularColorMap'];
const matsOf = (root) => { const s = new Set(); root?.traverse((o) => { if (o.isMesh) for (const m of [].concat(o.material)) if (m) s.add(m); }); return s; };
export const texturesOf = (root) => { const s = new Set(); for (const m of matsOf(root)) for (const k of SLOTS) if (m[k]?.isTexture) s.add(m[k]); return s; };
let inGame = false; // окно регистрации рисует другой WebGL: до города картинки ещё понадобятся
const opts = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
// Цветокоррекция и размер под устройство. Исходный снимок и рабочий холст освобождаются сразу;
// при release картинка закрывается, как только попала в видеопамять, — вторая копия в памяти не нужна.
export async function fitModel(root, kind, release = false) {
  const low = G.settings?.graphics === 'low', compact = compactDevice(), swap = new Map(), live = new Map();
  for (const m of matsOf(root)) for (const k of SLOTS) {
    const t = m[k]; if (!t?.isTexture) continue;
    if (!swap.has(t)) swap.set(t, await fitTexture(t, k === 'map' ? kind : null, k === 'map' ? (compact ? 512 : 1024) : low ? 256 : compact ? 512 : 1024));
    m[k] = swap.get(t);
  }
  const out = new Set(swap.values()); for (const t of out) live.set(t.source, (live.get(t.source) || 0) + 1);
  const keep = new Set([...out].map((t) => t.image));
  for (const t of swap.keys()) if (!keep.has(t.image)) t.image?.close?.();
  if (release) for (const t of out) t.onUpdate = () => {
    if (!inGame) return; t.onUpdate = null;
    const n = live.get(t.source) - 1; live.set(t.source, n); if (n <= 0) t.image?.close?.();
  };
}
async function fitTexture(t, kind, max) {
  const g = kind ? gradeTexture(t, kind) : t, img = g.image;
  if (!img?.width || typeof createImageBitmap !== 'function') return g;
  const k = Math.min(1, max / Math.max(img.width, img.height)), canvas = g !== t;
  if (k === 1 && !canvas) return g;
  try {
    const o = k < 1 ? { ...opts, resizeWidth: Math.max(1, Math.round(img.width * k)), resizeHeight: Math.max(1, Math.round(img.height * k)), resizeQuality: 'medium' } : opts;
    const b = await createImageBitmap(img, o), r = canvas ? g : t.clone();
    r.source = new THREE.Source(b); r.needsUpdate = true;
    if (canvas) img.width = img.height = 0; // память холстов на iPhone ограничена отдельно
    return r;
  } catch (e) { if (kindOf(e) === 'memory') throw e; return g; }
}
// модель прочитана: разобранный файл и копии картинок загрузчика больше не нужны
async function openModel(url, kind, release) {
  let gltf;
  try { gltf = await loadRetry((u) => loader.loadAsync(u), url); }
  catch (e) { if (!url.startsWith('assets/gta/')) throw e; gltf = await loader.loadAsync(url.replace('gta/', '')); }
  delete gltf.parser;
  if (gltf.scene?.children[0]?.userData.gta) shareTextures(gltf.scene); else await fitModel(gltf.scene, kind, release);
  return gltf;
}
function freeModel(g) {
  for (const t of texturesOf(g.scene)) { t.onUpdate = null; t.dispose(); t.image?.close?.(); }
  g.scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.skeleton?.dispose(); for (const m of [].concat(o.material)) m.dispose(); } });
}

// Стартовые скины для окна регистрации: до «Играть» остальные модели не загружаются, чтобы лаунчер был лёгким
export const loadPreview = () => loadAssets(null, null, ['bomzh', 'w_homeless']);

const shuffle = (l) => { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
// модели на старте: основа, свой скин и (без сервера) прохожие в пределах бюджета, вперемешку мужские и женские
export function startChars(skin, civil = true) {
  const l = ['man', 'woman']; if (CHARS.includes(skin)) l.push(skin);
  if (civil) {
    const m = shuffle(CHARS.filter((c) => c.startsWith('civ_'))), w = shuffle(CHARS.filter((c) => c.startsWith('w_') && c !== 'w_homeless')), n = budget().civil;
    for (let i = 0; i < n && (m.length || w.length); i++) l.push((i % 4 === 1 && w.length ? w : m.length ? m : w).pop());
  }
  return [...new Set(l)];
}

export async function loadAssets(onProgress, renderer, onlyChars = null, startSkin = null, civil = true) {
  const jobs = [];
  if (!onlyChars) inGame = true;
  if (!A.animsGltf) jobs.push(['anims', 'assets/chars/anims.glb', async (u) => { A.animsGltf = await openModel(u, 'anims'); }]);
  for (const c of onlyChars || startChars(startSkin, civil)) jobs.push(['char', `assets/chars/${c}.glb`, () => readChar(c)]);
  if (!onlyChars) {
    // машины GTA San Andreas, если они есть в сборке; остальные — свои
    const gtaCars = await fetch('assets/gta/cars/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    for (const c of CARS) jobs.push(['car', `assets/${gtaCars.includes(c) ? 'gta/' : ''}cars/${c}.glb`, async (u) => { A.cars[c] = await openModel(u, 'car'); }]);
    jobs.push(['city', 'assets/city/handprops.glb', async (u) => { A.city.handprops = await openModel(u, 'city'); }]);
    for (const k of ['day', 'night']) jobs.push(['hdr', `assets/hdr/${k}.hdr`, async (u) => { A.hdr[k] = await loadRetry((x) => new RGBELoader().loadAsync(x), u); }]);
  }
  const gta = loadGtaAnims();
  const res = await runJobs(jobs, onProgress, ([, url, run]) => run(url));
  await gta;
  try { prepareCharacters(); } catch (e) { console.warn('Ошибка подготовки анимаций:', e); }
  if (!A.chars.man && !A.chars.woman && !onlyChars) throw res.error || new GameError('missing', 'модели персонажей');
  if (onlyChars) return res;
  if (!A.guns) A.guns = await new GLTFLoader().loadAsync('assets/gta/guns.glb').then((g) => g.scene).catch(() => null);
  A.fleet = new Set(await fetch('assets/gta/fleet/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []));
  A.residents = new Set(await fetch('assets/gta/peds/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []));
  try { prepareCars(); } catch (e) { console.warn('Ошибка подготовки транспорта:', e); }
  return res;
}

// Встроенный город: читается, только если карты GTA San Andreas нет
export async function loadCity(onProgress, renderer) {
  const lowMemoryDevice = typeof navigator !== 'undefined' && (Number(navigator.deviceMemory) || 4) <= 2;
  const lowCoreDevice = typeof navigator !== 'undefined' && (Number(navigator.hardwareConcurrency) || 4) <= 2;
  const skipBig = lowMemoryDevice || lowCoreDevice || G.settings?.graphics === 'low', jobs = [];
  for (const c of CITY) if (!A.city[c] && !(skipBig && BIG_CITY.includes(c))) jobs.push(['city', `assets/city/${c}.glb`, async (u) => { A.city[c] = await openModel(u, 'city'); }]);
  const tex = (name, ext = 'jpg') => { if (!A.tex[name]) jobs.push(['tex', `assets/tex/${name}.${ext}`, async (url) => {
    const t = await loadRetry((u) => texLoader.loadAsync(u), url);
    t.colorSpace = /_n$/.test(name) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
    A.tex[name] = gradeTexture(t, name);
  }]); };
  for (const t of ['asphalt', 'asphalt_n', 'asphalt_plain', 'crosswalk', 'sidewalk', 'sidewalk_n', 'grass', 'dirt', 'concrete', 'roof']) tex(t);
  for (const f of ['facade0', 'facade1', 'facade2', 'facade3', 'facade4', 'facade5', 'house0', 'house1', 'house2', 'store']) { tex(f); tex(f + '_e'); }
  for (let k = 0; k < 4; k++) tex('graffiti' + k, 'png');
  return runJobs(jobs, onProgress, ([, url, run]) => run(url));
}

// ---------- персонажи по мере надобности ----------
const charWait = new Map(), charUsed = new Map();
export const charKnown = (key) => CHARS.includes(key);
function readChar(key) {
  charUsed.set(key, performance.now());
  if (A.chars[key]) return Promise.resolve(A.chars[key]);
  if (!charWait.has(key)) charWait.set(key, openModel(`assets/chars/${key}.glb`, 'char', true).then((g) => (A.chars[key] = g)).finally(() => charWait.delete(key)));
  return charWait.get(key);
}
// must — модель нужна обязательно (сам игрок); остальные сверх бюджета остаются в замене
export async function loadChar(key, must = false) {
  if (A.chars[key]) { charUsed.set(key, performance.now()); return A.chars[key]; }
  if (!charKnown(key)) throw new Error('Нет модели ' + key);
  const room = () => CHARS.filter((c) => A.chars[c] || charWait.has(c)).length < budget().total;
  if (!must && !charWait.has(key) && !room()) { trimChars(charsInScene(), 0); if (!room()) throw Object.assign(new Error('Бюджет моделей занят: ' + key), { busy: true }); }
  const g = await readChar(key); prepareCharacters(); return g;
}
// модели, которые сейчас есть в сцене (и сотрудники закрытых интерьеров): их выгружать нельзя
export function charsInScene() { const s = new Set(); G.scene?.traverse((o) => { if (o.userData.char) s.add(o.userData.char); }); return s; }
export function trimChars(inUse, spare = 1) {
  const now = performance.now(), base = (k) => k === 'man' || k === 'woman';
  const l = [...charUsed].filter(([k, t]) => A.chars[k] && !base(k) && !inUse.has(k) && now - t > 5000).sort((a, b) => a[1] - b[1]);
  let n = CHARS.filter((c) => A.chars[c]).length - budget().total + 1 - spare;
  for (const [k] of l) { if (n-- <= 0) break; dropChar(k); }
}
function dropChar(k) { const g = A.chars[k]; delete A.chars[k]; delete A.clips[k]; charUsed.delete(k); dropRig(k); freeModel(g); }

// Общие текстуры машин GTA (кузов, фары, шины) — одна копия в памяти на все модели
const shared = new Map();
function shareTextures(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    for (const k of ['map', 'emissiveMap']) {
      const t = o.material[k]; if (!t) continue;
      if (!/^vehicle/.test(t.name)) { t.anisotropy = 4; continue; }
      if (!shared.has(t.name)) { t.anisotropy = 4; shared.set(t.name, t); } else if (shared.get(t.name) !== t) { t.dispose(); o.material[k] = shared.get(t.name); }
    }
  });
}

// ---------- Парк GTA: модель читается, когда машина понадобилась ----------
const fleetTex = new Map(), fleetWait = new Map(), fleetUsed = new Map();
function fleetTexture(name, srgb = true) {
  if (!/\.\w+$/.test(name)) name += '.png';
  if (!fleetTex.has(name)) fleetTex.set(name, texLoader.loadAsync('assets/gta/fleet/tex/' + name).then((t) => {
    t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
  }).catch((e) => { fleetTex.delete(name); throw e; }));
  return fleetTex.get(name);
}
export const fleetHas = (model) => !!A.fleet?.has(model);
export function loadFleet(model) {
  fleetUsed.set(model, performance.now());
  if (A.cars[model]) return Promise.resolve(A.cars[model]);
  if (!fleetHas(model)) return Promise.reject(new Error('Нет модели ' + model));
  if (!fleetWait.has(model)) fleetWait.set(model, loader.loadAsync(`assets/gta/fleet/${model}.glb`).then(async (g) => {
    const jobs = [];
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      const m = o.material, u = m.userData || {};
      if (u.gt) jobs.push(fleetTexture(u.gt).then((t) => { m.map = t; m.needsUpdate = true; }));
      if (u.ge) jobs.push(fleetTexture(u.ge).then((t) => { m.emissiveMap = t; m.needsUpdate = true; }));
    });
    await Promise.all(jobs); shareTextures(g.scene);
    A.cars[model] = g; prepareCars([[model, g]]);
    return g;
  }).finally(() => fleetWait.delete(model)));
  return fleetWait.get(model);
}
// давно не нужные модели выгружаются: в памяти остаётся не больше limit
export function trimFleet(inUse, limit = 40) {
  const l = [...fleetUsed].filter(([m]) => A.cars[m] && fleetHas(m) && !inUse.has(m)).sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < l.length + inUse.size - limit && i < l.length; i++) {
    const [m] = l[i], g = A.cars[m]; delete A.cars[m]; fleetUsed.delete(m);
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose(); A.lightMats.delete(o.material);
      for (const k of ['map', 'emissiveMap']) { const t = o.material[k]; if (t && !shared.has(t.name) && ![o.material.userData.gt, o.material.userData.ge].some(Boolean)) t.dispose(); }
      o.material.dispose();
    });
  }
}

// ---------- Жители GTA: читаются по одному ----------
const resWait = new Map(), resUsed = new Map();
export const residentHas = (n) => !!A.residents?.has(n);
export function loadResident(n) {
  const key = 'p_' + n; resUsed.set(key, performance.now());
  if (A.chars[key]) return Promise.resolve(A.chars[key]);
  if (!residentHas(n)) return Promise.reject(new Error('Нет модели ' + n));
  if (!resWait.has(n)) resWait.set(n, loader.loadAsync(`assets/gta/peds/${n}.glb`).then((g) => { A.chars[key] = g; prepareCharacters(); return g; }).finally(() => resWait.delete(n)));
  return resWait.get(n);
}
export function trimResidents(inUse, limit = 34) {
  const l = [...resUsed].filter(([k]) => A.chars[k] && !inUse.has(k)).sort((a, b) => a[1] - b[1]);
  for (let i = 0; i < l.length + inUse.size - limit && i < l.length; i++) {
    const [k] = l[i], g = A.chars[k]; delete A.chars[k]; delete A.clips[k]; resUsed.delete(k); dropRig(k); freeModel(g);
  }
}

// ---------- Персонажи ----------
function findHips(root) {
  let h = null;
  root.traverse((o) => { if (!h && /Hips$/.test(o.name)) h = o; });
  return h;
}

const baseName = (n) => n.replace(/^mixamorig/, '');

// Запомнить мировые повороты костей (по базовому имени)
function snapshot(root) {
  root.updateMatrixWorld(true);
  const q = {};
  root.traverse((o) => { q[baseName(o.name)] = o.getWorldQuaternion(new THREE.Quaternion()); });
  return q;
}

// Применить первый кадр клипа к скелету (для эталонной T-позы)
function poseFromClip(root, clip) {
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  mixer.setTime(0);
  return mixer;
}

// Перенос анимаций между разными скелетами через мировые повороты относительно T-позы
function prepareCharacters() {
  const src = A.animsGltf;
  if (!src) return;
  const sroot = src.scene;
  const sTPose = src.animations.find((c) => c.name === 'TPose');
  const sHips = findHips(sroot);
  if (!sTPose || !sHips) { console.warn('Пропущена подготовка анимаций: нет TPose или Hips'); return; }
  const sBones = {};
  sroot.traverse((o) => { sBones[baseName(o.name)] = o; });
  // эталон источника
  let m = poseFromClip(sroot, sTPose);
  const sRef = snapshot(sroot);
  const sHipsRef = sHips.getWorldPosition(new THREE.Vector3());
  m.stopAllAction(); m.uncacheRoot(sroot);

  // направления костей источника (кость → единственный дочерний) в эталонной позе
  sroot.updateMatrixWorld(true);
  const sPos = (n) => sBones[n].getWorldPosition(new THREE.Vector3());
  const sDir = {};
  for (const [n, o] of Object.entries(sBones)) {
    const kids = o.children.filter((c) => sBones[baseName(c.name)]);
    if (kids.length === 1) sDir[n] = sPos(baseName(kids[0].name)).sub(sPos(n)).normalize();
  }
  const sLat = sPos('RightUpLeg').sub(sPos('LeftUpLeg')).setY(0).normalize();

  for (const [key, g] of Object.entries(A.chars)) {
    if (A.clips[key]) continue; // подготовлен для окна регистрации
    const root = g.scene;
    if (!root || !findHips(root)) { console.warn('Пропущена модель персонажа без Hips:', key); continue; }
    const saved = new Map();
    root.traverse((o) => saved.set(o, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
    const tTPose = g.animations.find((c) => c.name === 'TPose');
    let tm = null;
    if (tTPose) tm = poseFromClip(root, tTPose);
    root.updateMatrixWorld(true);
    const tBones = {};
    root.traverse((o) => { tBones[baseName(o.name)] = o; });
    const tPos = (n) => tBones[n].getWorldPosition(new THREE.Vector3());
    const tLat = tPos('RightUpLeg').sub(tPos('LeftUpLeg')).setY(0).normalize();
    const R = new THREE.Quaternion().setFromUnitVectors(sLat, tLat);
    const Rinv = R.clone().invert();
    // выравнивание цели в T-позу источника
    const alignOrder = [];
    findHips(root).traverse((o) => alignOrder.push(o));
    for (const o of alignOrder) {
      const n = baseName(o.name);
      if (!sDir[n]) continue;
      const kids = o.children.filter((c) => sBones[baseName(c.name)] && tBones[baseName(c.name)]);
      if (kids.length !== 1) continue;
      const cur = kids[0].getWorldPosition(new THREE.Vector3()).sub(o.getWorldPosition(new THREE.Vector3())).normalize();
      const want = sDir[n].clone().applyQuaternion(R);
      if (cur.angleTo(want) < 0.02) continue;
      const swing = new THREE.Quaternion().setFromUnitVectors(cur, want);
      const W = o.getWorldQuaternion(new THREE.Quaternion());
      const P = o.parent.getWorldQuaternion(new THREE.Quaternion());
      o.quaternion.copy(P.invert().multiply(swing.multiply(W)));
      o.updateMatrixWorld(true);
    }
    const tRef = snapshot(root);
    if (tm) { tm.stopAllAction(); tm.uncacheRoot(root); }
    for (const [o, [p, q, sc]] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(sc); }
    root.updateMatrixWorld(true);
    const tHips = findHips(root);
    const tHipsRestWorld = tHips.getWorldPosition(new THREE.Vector3());
    const ratio = tHipsRestWorld.y / Math.max(0.01, sHipsRef.y);
    // порядок обхода: родители раньше детей
    const order = [];
    tHips.traverse((o) => order.push(o));
    // данные для наложения анимаций GTA: клипы строятся по мере надобности (gtaanim.js)
    const parentInv = tHips.parent.matrixWorld.clone().invert();
    const flip = tLat.x > 0; // персонаж смотрит в −Z, createCharacter развернёт его лицом в +Z
    const G2 = R.clone().multiply(new THREE.Quaternion(0, 1, 0, 0)); // клипы GTA смотрят в +Z, исходный скелет — в −Z
    setRig(key, {
      R: G2, Rinv: G2.clone().invert(), tRef, order, rest: new Map(order.map((o) => [o, saved.get(o)[1]])), hips: tHips, hipsWorld: tHipsRestWorld.clone(), ratio: tHipsRestWorld.y,
      parentQ: tHips.parent.getWorldQuaternion(new THREE.Quaternion()), toLocal: (v) => v.applyMatrix4(parentInv),
      face: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), flip ? Math.PI : 0),
    });
    const clips = {};
    for (const clip of src.animations) {
      if (clip.name === 'TPose' || key.startsWith('p_')) continue; // жителям GTA хватает анимаций GTA
      const times = clip.tracks[0].times;
      const values = new Map(order.map((o) => [o, new Float32Array(times.length * 4)]));
      const hipsPos = new Float32Array(times.length * 3);
      const sm = new THREE.AnimationMixer(sroot);
      sm.clipAction(clip).play();
      const world = new Map();
      const tmpQ = new THREE.Quaternion(), inv = new THREE.Quaternion();
      for (let i = 0; i < times.length; i++) {
        sm.setTime(times[i]);
        sroot.updateMatrixWorld(true);
        world.clear();
        for (const o of order) {
          const n = baseName(o.name);
          const parentW = world.get(o.parent) || o.parent.getWorldQuaternion(new THREE.Quaternion());
          let W;
          if (sBones[n] && sRef[n] && tRef[n]) {
            const Ws = sBones[n].getWorldQuaternion(new THREE.Quaternion());
            const D = Ws.multiply(inv.copy(sRef[n]).invert());
            W = R.clone().multiply(D).multiply(Rinv).multiply(tRef[n]);
          } else {
            W = parentW.clone().multiply(saved.get(o)[1]);
          }
          world.set(o, W);
          const local = tmpQ.copy(parentW).invert().multiply(W);
          local.toArray(values.get(o), i * 4);
        }
        // вертикальное покачивание бёдер
        const dy = (sHips.getWorldPosition(new THREE.Vector3()).y - sHipsRef.y) * ratio;
        const wp = tHipsRestWorld.clone(); wp.y += dy;
        tHips.parent.worldToLocal(wp).toArray(hipsPos, i * 3);
      }
      sm.stopAllAction(); sm.uncacheRoot(sroot);
      const tracks = [];
      for (const o of order) tracks.push(new THREE.QuaternionKeyframeTrack(o.name + '.quaternion', times, values.get(o)));
      tracks.push(new THREE.VectorKeyframeTrack(tHips.name + '.position', times, hipsPos));
      const name = clip.name.toLowerCase();
      clips[name] = new THREE.AnimationClip(name, clip.duration, tracks);
    }
    A.clips[key] = clips;
    root.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; }
    });
  }
}

const SKIN_TONES = ['#ffffff', '#f3d6c0', '#d9b090', '#a87858'];

// look: { top, bottom, shoes, skin } — цвета-множители для текстур одежды
export function createCharacter(type = 'man', look = null) {
  const sourceKey = A.chars[type] ? type : A.chars.man ? 'man' : Object.keys(A.chars)[0];
  const g = sourceKey ? A.chars[sourceKey] : null;
  if (!g || !g.scene) throw new Error('Не загружена ни одна 3D-модель персонажа');
  const root = SkeletonUtils.clone(g.scene);
  if (look) {
    root.traverse((o) => {
      if (!o.isMesh) return;
      const n = o.material.name || '';
      let c = null;
      if (/Outfit_Top/.test(n)) c = look.top;
      else if (/Outfit_Bottom/.test(n)) c = look.bottom;
      else if (/Outfit_Footwear/.test(n)) c = look.shoes;
      else if (/Wolf3D_(Skin|Body)/.test(n)) c = look.skin != null ? SKIN_TONES[look.skin % SKIN_TONES.length] : null;
      else if (/Ch03_Body/.test(n)) c = look.top ? new THREE.Color(look.top).lerp(new THREE.Color('#ffffff'), 0.6) : null;
      else if (/Vanguard/.test(n) && look.top) c = new THREE.Color(look.top).lerp(new THREE.Color('#ffffff'), 0.5);
      if (c) { o.material = o.material.clone(); o.material.userData.own = true; o.material.color.set(c); }
    });
  }
  const mixer = new THREE.AnimationMixer(root);
  const clips = A.clips[type] || A.clips[sourceKey] || A.clips.man || {};
  const actions = {};
  for (const [k, c] of Object.entries(clips)) actions[k] = mixer.clipAction(c);
  let current = null, currentName;
  const play = (name, fade = 0.25, speed = 1) => {
    const a = actions[name];
    if (!a) return;
    a.timeScale = speed;
    if (current === a) return;
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if ((name === 'walk' && currentName === 'run') || (name === 'run' && currentName === 'walk')) {
      a.time = current.time / current.getClip().duration * a.getClip().duration;
    }
    currentName = name;
    if (current) current.fadeOut(fade);
    current = a;
  };
  play('idle', 0);
  // модель смотрит в +Z (полицейский исходно смотрит в -Z)
  root.updateMatrixWorld(true);
  const bones = {};
  root.traverse((o) => { if (o.isBone || /Hips|Spine|Arm|Hand|Head|Leg/.test(o.name)) bones[baseName(o.name)] = o; });
  if (bones.LeftUpLeg && bones.RightUpLeg) {
    const l = bones.LeftUpLeg.getWorldPosition(new THREE.Vector3()), r = bones.RightUpLeg.getWorldPosition(new THREE.Vector3());
    // для персонажа, смотрящего в +Z, левая нога находится в +X
    if (l.x < r.x) root.rotation.y = Math.PI;
  }
  const group = new THREE.Group();
  group.add(root); group.userData.char = sourceKey;
  return { group, root, mixer, actions, play, type, bones, rigKey: sourceKey, woman: /^(woman|w_)/.test(sourceKey) || RESIDENTS[sourceKey.slice(2)]?.[1] === 'f' && sourceKey.startsWith('p_') };
}

// Персонаж ушёл или переоделся: свои материалы и текстуры костей освобождаются, модель остаётся для остальных
export function freeCharacter(ch) {
  ch.mixer.stopAllAction(); ch.mixer.uncacheRoot(ch.root);
  ch.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); if (o.isMesh && o.material?.userData?.own) o.material.dispose(); });
}

// Направить кость (bone → child) в заданном мировом направлении (после обновления микшера)
const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
export function aimBone(bone, child, dir, weight = 1) {
  if (!bone || !child) return;
  bone.updateWorldMatrix(true, true);
  const cur = child.getWorldPosition(_v1).sub(bone.getWorldPosition(_v2)).normalize();
  _q1.setFromUnitVectors(cur, dir);
  if (weight < 1) _q1.slerp(_q3.identity(), 1 - weight);
  const W = bone.getWorldQuaternion(_q2);
  const P = bone.parent.getWorldQuaternion(_q3);
  bone.quaternion.copy(P.invert().multiply(_q1.multiply(W)));
  bone.updateWorldMatrix(false, true);
}

// Части пропа (геометрия + материал + матрица относительно корня) для InstancedMesh
export function propParts(name) {
  const g = A.city.props;
  if (!g) return [];
  const obj = g.scene.getObjectByName(name);
  if (!obj) return [];
  obj.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().makeTranslation(-obj.matrixWorld.elements[12], -obj.matrixWorld.elements[13], -obj.matrixWorld.elements[14]);
  const parts = [];
  obj.traverse((o) => {
    if (o.isMesh) parts.push({ geometry: o.geometry, material: o.material, matrix: inv.clone().multiply(o.matrixWorld) });
  });
  return parts;
}

// ---------- Машины ----------
function prepareCars(list = Object.entries(A.cars)) {
  for (const [model, g] of list) {
    const own = g.scene.children[0]?.userData;
    if (own?.gta && CAR_MODELS[model]) { const [wid, h, len] = own.dim; Object.assign(CAR_MODELS[model], CAR_MODELS[model].fleet ? {} : { wid: Math.min(wid, 2.1), h, len }); }
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      const m = o.material;
      if (!m) return;
      if (/Glass/i.test(m.name)) {
        // тонированное стекло: сквозь него виден салон
        m.transparent = true; m.opacity = 0.58; m.depthWrite = false;
        m.color.set('#0a1117'); m.metalness = 0.1; m.roughness = 0.04; m.envMapIntensity = 1.4;
        o.castShadow = false;
      } else if (/Chrome|Housing|Rim/.test(m.name)) {
        m.envMapIntensity = 1.3;
      } else if (/Interior|Dash|Tire|Plastic/.test(m.name)) {
        o.castShadow = !/Interior|Dash/.test(m.name);
      }
      if (/^(tub|interior)/.test(o.name) || /^(tub|interior)/.test(o.parent?.name || '')) o.castShadow = false;
    });
  }
}

// Номерные знаки: оригинальный формат Vexorium (буква, 3 цифры, 2 буквы, регион)
const PLATE_LETTERS = 'ABEKMHOPCTYX';
const plateCache = [];
function plateTexture() {
  if (plateCache.length < 24 || Math.random() < 0.02) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 112;
    const g = c.getContext('2d');
    const L = () => PLATE_LETTERS[Math.floor(Math.random() * PLATE_LETTERS.length)];
    const num = String(Math.floor(Math.random() * 999) + 1).padStart(3, '0');
    const reg = String([77, 99, 177, 23, 50, 78, 161, 197][Math.floor(Math.random() * 8)]);
    g.fillStyle = '#fafaf6'; g.fillRect(0, 0, 512, 112);
    g.strokeStyle = '#141416'; g.lineWidth = 5;
    g.beginPath(); g.roundRect(3, 3, 506, 106, 10); g.stroke();
    const rx = 389;
    g.beginPath(); g.moveTo(rx, 6); g.lineTo(rx, 106); g.stroke();
    g.fillStyle = '#101012'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const big = 'bold 82px "DejaVu Sans Condensed", "Arial Narrow", Arial, sans-serif';
    const small = 'bold 64px "DejaVu Sans Condensed", "Arial Narrow", Arial, sans-serif';
    const parts = [[L(), small], [num, big], [L() + L(), small]];
    const ws = parts.map(([t, f]) => { g.font = f; return g.measureText(t).width; });
    let x = (rx - ws.reduce((a, b) => a + b, 0) - 20) / 2;
    parts.forEach(([t, f], i) => { g.font = f; g.fillText(t, x, 98); x += ws[i] + 10; });
    g.textAlign = 'center';
    g.font = `bold ${reg.length > 2 ? 44 : 52}px "DejaVu Sans Condensed", Arial, sans-serif`;
    g.fillText(reg, (rx + 509) / 2, 62);
    g.font = 'bold 22px Arial, sans-serif'; g.textAlign = 'left';
    g.fillText('VXR', rx + 10, 96);
    const fx = rx + 66, fw = 509 - 10 - fx;
    ['#ffffff', '#2878c8', '#e6aa14'].forEach((col, i) => { g.fillStyle = col; g.fillRect(fx, 78 + i * 7, fw, 7); });
    g.strokeStyle = '#1e1e1e'; g.lineWidth = 1; g.strokeRect(fx, 78, fw, 21);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4;
    plateCache.push(t);
    if (plateCache.length > 24) plateCache.shift();
    return t;
  }
  return plateCache[Math.floor(Math.random() * plateCache.length)];
}

// Build one machined alloy per source rim. Keep the tyre, hub bolts, brakes and
// steering hierarchy from the GLB, including its mirrored local axle direction.
const alloys = new WeakMap();
function alloy(source, spokes) {
  if (alloys.has(source)) return alloys.get(source);
  source.computeBoundingBox();
  const { min, max } = source.boundingBox;
  const r = (max.z - min.z) / 2;
  if (r < 0.12 || r > 0.4) return source;
  const side = max.x > -min.x ? 1 : -1;
  const face = side > 0 ? max.x : min.x;
  const parts = [];
  const ring = (radius, thickness, x) => new THREE.TorusGeometry(radius, thickness, 6, 32)
    .rotateY(Math.PI / 2).translate(x, 0, 0);
  parts.push(ring(r * 0.96, r * 0.04, face - side * 0.01));
  parts.push(new THREE.CylinderGeometry(r * 0.26, r * 0.26, 0.04, 20)
    .rotateZ(Math.PI / 2).translate(face - side * 0.024, 0, 0));
  for (let i = 0; i < spokes; i++) {
    for (const split of [-1, 1]) {
      parts.push(new THREE.BoxGeometry(0.022, r * 0.8, r * 0.085)
        .rotateX(split * 0.17).translate(face - side * 0.015, r * 0.59, split * r * 0.09)
        .rotateX(i * Math.PI * 2 / spokes));
    }
  }
  const geometry = mergeGeometries(parts);
  alloys.set(source, geometry);
  return geometry;
}

export function createCarModel(model, color) {
  const g = A.cars[model];
  if (!g) return null;
  const root = g.scene.clone(true), gta = root.children[0]?.userData.gta ? root.children[0].userData : null;
  const paint = new THREE.MeshPhysicalMaterial();
  let paintSet = false, plateMat = null;
  if (gta) { const kit = root.getObjectByName('kit'); if (kit) kit.visible = false; } // детали для аварий, см. carparts.js
  const wheels = [], front = [], sirenMats = [], rotors = [];
  root.traverse((o) => {
    if (!gta && o.isMesh && o.material?.name === 'Rim' && /^(sport|muscle|sedan|lux|hatch|suv)$/.test(model)) {
      o.geometry = alloy(o.geometry, model === 'lux' ? 9 : model === 'sport' ? 7 : 5);
    }
    if (o.isMesh && /Glass/i.test(o.material?.name || '')) o.material = o.material.clone();
    if (o.isMesh && o.material?.name === 'Paint') {
      if (!paintSet) { paint.copy(o.material); paintSet = true; }
      o.material = paint;
    }
    if (o.isMesh && o.material?.name === 'Plate' && typeof document !== 'undefined') {
      if (!plateMat) { plateMat = o.material.clone(); plateMat.map = plateTexture(); }
      o.material = plateMat;
    }
    if (o.isMesh && o.material) {
      const sourceMats = Array.isArray(o.material) ? o.material : [o.material];
      const ownMats = sourceMats.map((m) => {
        const humveeBeacon = model === 'humvee' && m?.name === 'MediumBlue';
        if (/Siren/i.test(m?.name || '') || humveeBeacon) { const own = m.clone(); if (humveeBeacon) { own.name = 'SirenBlue'; own.emissive?.set(0x185bff); own.emissiveIntensity = 0; } sirenMats.push(own); return own; }
        if (/HeadLight|TailLight|TaxiSign/i.test(m?.name || '')) A.lightMats.add(m);
        return m;
      });
      if (Array.isArray(o.material)) o.material = ownMats; else if (ownMats[0] !== o.material) o.material = ownMats[0];
    }
    if (/^(static|moving)_/.test(o.name)) rotors.push({ o, axis: o.userData.axis || 'y', fast: /^moving/.test(o.name) });
    if (/^wheel_[A-Z0-9]+$/.test(o.name)) {
      const spin = o.children.find((c) => /_spin$/.test(c.name)) || o;
      wheels.push(spin);
      if (/^wheel_F/.test(o.name)) front.push(o);
    }
  });
  // автомобильная эмаль: металлик под лаком (clearcoat) с отражениями окружения
  paint.clearcoat = 1;
  paint.clearcoatRoughness = 0.06;
  paint.roughness = 0.25;
  paint.envMapIntensity = 1.15;
  if (color) paint.color.set(color);
  const hsl = paint.color.getHSL({});
  paint.metalness = hsl.l > 0.55 ? 0.15 : hsl.s < 0.15 ? 0.6 : 0.45;
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.add(root);
  group.add(body);
  const radius = wheels[0]?.parent?.position.y;
  const rollingRadius = radius > 0.18 && radius < 0.7 ? radius : 0.34;
  const spot = (p) => (p ? { x: p[0], y: p[1], z: p[2] } : null);
  return { group, body, root, wheels, front, sirenMats, paint, rollingRadius: gta?.radius || rollingRadius, seat: spot(gta?.seat), back: spot(gta?.back), engine: spot(gta?.engine), cap: spot(gta?.cap), gta: gta?.gta, rotors };
}
