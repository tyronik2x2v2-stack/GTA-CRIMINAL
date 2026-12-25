// Загрузка 3D-ресурсов (GLB-модели, текстуры, HDR) и создание экземпляров.
import * as THREE from '../lib/three.module.min.js';
import { gradeTexture, compactDevice } from './textures.js';
import { G } from './state.js';
import { kindOf, GameError } from './errors.js';
import { GLTFLoader } from '../lib/addons/loaders/GLTFLoader.js';
import { RGBELoader } from '../lib/addons/loaders/RGBELoader.js';
import { loadGtaAnims, setRig, dropRig } from './gtaanim.js';
import { gtaGlb, gtaTexture, gtaJson, carKey } from './gtafiles.js';
import { isOwn } from './owncars.js';
import { RESIDENTS } from './population.js';
import { CAR_MODELS } from './models.js'; // только во время работы: модули ссылаются друг на друга
import * as SkeletonUtils from '../lib/addons/utils/SkeletonUtils.js';

export const A = { rig: null, chars: {}, cars: {}, city: {}, tex: {}, hdr: {}, lightMats: new Set() };

// Люди, машины и оружие — только из файлов GTA San Andreas (assets/gta). Своих моделей у игры нет: если файлов нет, игра не запускается,
// а лаунчер их скачивает. Модели читаются, когда персонаж или машина появились рядом, а давно не нужные выгружаются.
const BASE = ['wmyst', 'wfyst']; // стоят на месте тех, чья модель ещё читается
export const CHAR_LIMIT = { low: 16, medium: 26, high: 40 }; // сколько моделей людей держать в памяти
const CARS = ['sedan', 'hatch', 'suv', 'muscle', 'van', 'scooter', 'sport', 'taxi', 'police', 'pickup', 'lux', 'moto'];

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
const texturesOf = (root) => { const s = new Set(); for (const m of matsOf(root)) for (const k of SLOTS) if (m[k]?.isTexture) s.add(m[k]); return s; };
const opts = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };
// Цветокоррекция и размер под устройство. Исходный снимок и рабочий холст освобождаются сразу.
async function fitModel(root, kind) {
  const low = G.settings?.graphics === 'low', compact = compactDevice(), swap = new Map();
  for (const m of matsOf(root)) for (const k of SLOTS) {
    const t = m[k]; if (!t?.isTexture) continue;
    if (!swap.has(t)) swap.set(t, await fitTexture(t, k === 'map' ? kind : null, k === 'map' ? (compact ? 512 : 1024) : low ? 256 : compact ? 512 : 1024));
    m[k] = swap.get(t);
  }
  const keep = new Set([...swap.values()].map((t) => t.image));
  for (const t of swap.keys()) if (!keep.has(t.image)) t.image?.close?.();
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
// модель встроенного города прочитана: разобранный файл и копии картинок загрузчика больше не нужны
async function openModel(url, kind) {
  const gltf = await loadRetry((u) => loader.loadAsync(u), url);
  delete gltf.parser; await fitModel(gltf.scene, kind);
  return gltf;
}
function freeModel(g) {
  for (const t of texturesOf(g.scene)) { t.dispose(); t.image?.close?.(); }
  g.scene.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.skeleton?.dispose(); for (const m of [].concat(o.material)) m.dispose(); } });
}

// скелет игры в эталонной позе: по нему движения GTA ложатся на любую модель
const loadRig = async () => (A.rig ||= await loadRetry((u) => loader.loadAsync(u), 'assets/rig.glb'));
const list = async (name) => { const l = await gtaJson(name); if (!Array.isArray(l) || !l.length) throw new GameError('missing', 'assets/gta/' + name); return new Set(l); };
async function loadPeople() {
  await loadRig();
  await loadGtaAnims();
  A.residents ||= await list('peds/index.json');
}
// Стартовые персонажи для окна регистрации: до «Играть» остальное не загружается, чтобы лаунчер был лёгким
export async function loadPreview(keys) { await loadPeople(); await Promise.all(keys.map((k) => loadChar(k))); }

export async function loadAssets(onProgress, skin = null) {
  await loadPeople();
  A.fleet = await list('fleet/index.json');
  const jobs = [];
  for (const k of new Set([...BASE.map((n) => 'p_' + n), skin])) if (k) jobs.push(['char', k, () => loadChar(k)]);
  for (const c of CARS) if (!A.cars[c]) jobs.push(['car', `assets/gta/cars/${c}.glb`, async () => { const g = await gtaGlb(loader, `cars/${c}.glb`); shareTextures(g.scene); A.cars[c] = g; }]);
  if (!A.guns) jobs.push(['guns', 'assets/gta/guns.glb', async () => { A.guns = (await gtaGlb(loader, 'guns.glb')).scene; }]);
  if (!A.city.handprops) jobs.push(['city', 'assets/city/handprops.glb', async (u) => { A.city.handprops = await openModel(u, 'city'); }]);
  for (const k of ['day', 'night']) if (!A.hdr[k]) jobs.push(['hdr', `assets/hdr/${k}.hdr`, async (u) => { A.hdr[k] = await loadRetry((x) => new RGBELoader().loadAsync(x), u); }]);
  const res = await runJobs(jobs, onProgress, ([, url, run]) => run(url));
  if (!A.guns || CARS.some((c) => !A.cars[c]) || BASE.some((n) => !A.chars['p_' + n])) throw res.error || new GameError('missing', 'assets/gta');
  prepareCars();
  return res;
}

// Встроенный город: читается, только если карты GTA San Andreas нет
export async function loadCity(onProgress, renderer) {
  const jobs = [];
  if (!A.city.props) jobs.push(['city', 'assets/city/props.glb', async (u) => { A.city.props = await openModel(u, 'city'); }]);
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

// ---------- люди: читаются по одному, когда понадобились ----------
const charWait = new Map(), charUsed = new Map();
export function loadChar(key) {
  charUsed.set(key, performance.now());
  if (A.chars[key]) return Promise.resolve(A.chars[key]);
  const n = key.slice(2);
  if (!A.residents?.has(n)) return Promise.reject(new GameError('missing', `assets/gta/peds/${n}.glb`));
  if (!charWait.has(key)) charWait.set(key, gtaGlb(loader, `peds/${n}.glb`).then((g) => { A.chars[key] = g; prepareCharacters(); return g; }).finally(() => charWait.delete(key)));
  return charWait.get(key);
}
export const residentHas = (n) => !!A.residents?.has(n);
// модели, которые сейчас есть в сцене (и сотрудники закрытых интерьеров): их выгружать нельзя
export function charsInScene() { const s = new Set(); G.scene?.traverse((o) => { if (o.userData.char) s.add(o.userData.char); }); if (G.stage?.char) s.add(G.stage.char); return s; }
export function trimChars(inUse) {
  const now = performance.now(), all = [...charUsed].filter(([k]) => A.chars[k]);
  let n = all.length - (CHAR_LIMIT[G.settings?.graphics] || CHAR_LIMIT.medium);
  for (const [k, t] of all.sort((a, b) => a[1] - b[1])) {
    if (n <= 0) break;
    if (BASE.includes(k.slice(2)) || inUse.has(k) || now - t < 15000) continue;
    const g = A.chars[k]; delete A.chars[k]; charUsed.delete(k); dropRig(k); freeModel(g); n--;
  }
}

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
  if (!fleetTex.has(name)) fleetTex.set(name, gtaTexture(texLoader, 'fleet/tex/' + name).then((t) => {
    t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
  }).catch((e) => { fleetTex.delete(name); throw e; }));
  return fleetTex.get(name);
}
export const fleetHas = (model) => isOwn(model) ? !brokenOwn.has(model) : !!A.fleet?.has(carKey(model));
const brokenOwn = new Set(); // своя модель не прочиталась: в списках её нет
export function loadFleet(name) {
  const model = carKey(name);
  fleetUsed.set(model, performance.now());
  if (A.cars[model]) return Promise.resolve(A.cars[model]);
  if (!fleetHas(model)) return Promise.reject(new Error('Нет модели ' + model));
  if (!fleetWait.has(model)) fleetWait.set(model, (isOwn(model) ? loader.loadAsync(`assets/cars/${model}.glb`).catch((e) => { brokenOwn.add(model); throw e; }) : gtaGlb(loader, `fleet/${model}.glb`)).then(async (g) => {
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
    for (const far of g.scene.userData.far?.values() || []) for (const q of far) q.geo.dispose(); // склейки для вида издалека (carfar.js)
    g.scene.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose(); A.lightMats.delete(o.material);
      for (const k of ['map', 'emissiveMap']) { const t = o.material[k]; if (t && !shared.has(t.name) && ![o.material.userData.gt, o.material.userData.ge].some(Boolean)) t.dispose(); }
      o.material.dispose();
    });
  }
}

// ---------- Персонажи ----------
// У 15 моделей GTA часть вершин одежды привязана к кости Root. Она стоит на месте, и при шаге или ударе
// куртка вытягивалась шипом. Эти вершины ведёт таз.
function rootToHips(root) {
  const hips = findHips(root);
  root.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const from = o.skeleton.bones.findIndex((b) => baseName(b.name) === 'Root'), to = o.skeleton.bones.indexOf(hips);
    const at = o.geometry.attributes.skinIndex, w = o.geometry.attributes.skinWeight; if (from < 0 || to < 0) return;
    for (let i = 0; i < at.count; i++) for (let k = 0; k < 4; k++) if (at.getComponent(i, k) === from && w.getComponent(i, k) > 0) at.setComponent(i, k, to);
    at.needsUpdate = true;
  });
}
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

// Применить первый кадр клипа к скелету (эталонная T-поза)
function poseFromClip(root, clip) {
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  mixer.setTime(0);
  return mixer;
}

// Подготовка моделей к движениям GTA: мировые повороты костей относительно общей T-позы. Сами клипы строит gtaanim.js
const rigged = new WeakSet();
function prepareCharacters() {
  const src = A.rig, sroot = src.scene, sTPose = src.animations.find((c) => c.name === 'TPose');
  const sBones = {};
  sroot.traverse((o) => { sBones[baseName(o.name)] = o; });
  // эталон источника
  let m = poseFromClip(sroot, sTPose);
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
    if (rigged.has(g)) continue;
    const root = g.scene;
    if (!root || !findHips(root)) { console.warn('Пропущена модель персонажа без Hips:', key); continue; }
    rootToHips(root);
    const saved = new Map();
    root.traverse((o) => saved.set(o, [o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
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
    for (const [o, [p, q, sc]] of saved) { o.position.copy(p); o.quaternion.copy(q); o.scale.copy(sc); }
    root.updateMatrixWorld(true);
    const tHips = findHips(root);
    const tHipsRestWorld = tHips.getWorldPosition(new THREE.Vector3());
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
    rigged.add(g);
    root.traverse((o) => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false; }
    });
  }
}

// новый человек с моделью key (p_<имя в GTA>); модель должна быть уже прочитана
export function createCharacter(key) {
  const g = A.chars[key];
  if (!g) throw new Error('Не загружена модель персонажа ' + key);
  charUsed.set(key, performance.now());
  const root = SkeletonUtils.clone(g.scene), mixer = new THREE.AnimationMixer(root);
  // модель смотрит в +Z
  root.updateMatrixWorld(true);
  const bones = {};
  root.traverse((o) => { if (o.isBone || /Hips|Spine|Arm|Hand|Head|Leg/.test(o.name)) bones[baseName(o.name)] = o; });
  if (bones.LeftUpLeg && bones.RightUpLeg) {
    const l = bones.LeftUpLeg.getWorldPosition(new THREE.Vector3()), r = bones.RightUpLeg.getWorldPosition(new THREE.Vector3());
    // для персонажа, смотрящего в +Z, левая нога находится в +X
    if (l.x < r.x) root.rotation.y = Math.PI;
  }
  const group = new THREE.Group();
  group.add(root); group.userData.char = key;
  return { group, root, mixer, type: key, bones, rigKey: key, woman: RESIDENTS[key.slice(2)]?.[1] === 'f' };
}

// Персонаж ушёл или переоделся: текстуры костей освобождаются, модель остаётся для остальных
export function freeCharacter(ch) {
  ch.mixer.stopAllAction(); ch.mixer.uncacheRoot(ch.root);
  ch.root.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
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
      // линзы и мелочь: тень кузова от них не меняется, а рисовать их пришлось бы второй раз
      if (/^(Lens|Plate|Badge|Seat|Engine|Dash|Caliper|Seam|Turn|HeadLight|TailLight|DoorTrim|Grille)/.test(m.name)) o.castShadow = false;
      if (m.transparent) m.forceSinglePass = true;
      if (/^(tub|interior)/.test(o.name) || /^(tub|interior)/.test(o.parent?.name || '')) o.castShadow = false;
    });
  }
}

// Номерные знаки: оригинальный формат Vexorium (буква, 3 цифры, 2 буквы, регион)
const PLATE_LETTERS = 'ABEKMHOPCTYX';
const plateCache = [], ownPlates = new Map();
// text — свой номер «A777AA77», без него — случайный из набора
export function plateTexture(text = '') {
  const own = /^([A-Z])(\d{3})([A-Z]{2})(\d{2,3})$/.exec(text); if (own && ownPlates.has(text)) return ownPlates.get(text);
  if (own || plateCache.length < 24 || Math.random() < 0.02) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 112;
    const g = c.getContext('2d');
    const L = () => PLATE_LETTERS[Math.floor(Math.random() * PLATE_LETTERS.length)];
    const num = own ? own[2] : String(Math.floor(Math.random() * 999) + 1).padStart(3, '0');
    const reg = own ? own[4] : String([77, 99, 177, 23, 50, 78, 161, 197][Math.floor(Math.random() * 8)]);
    g.fillStyle = '#fafaf6'; g.fillRect(0, 0, 512, 112);
    g.strokeStyle = '#141416'; g.lineWidth = 5;
    g.beginPath(); g.roundRect(3, 3, 506, 106, 10); g.stroke();
    const rx = 389;
    g.beginPath(); g.moveTo(rx, 6); g.lineTo(rx, 106); g.stroke();
    g.fillStyle = '#101012'; g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const big = 'bold 82px "DejaVu Sans Condensed", "Arial Narrow", Arial, sans-serif';
    const small = 'bold 64px "DejaVu Sans Condensed", "Arial Narrow", Arial, sans-serif';
    const parts = [[own ? own[1] : L(), small], [num, big], [own ? own[3] : L() + L(), small]];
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
    if (own) { ownPlates.set(text, t); if (ownPlates.size > 60) { const [k, x] = ownPlates.entries().next().value; ownPlates.delete(k); x.dispose(); } return t; }
    plateCache.push(t);
    if (plateCache.length > 24) plateCache.shift();
    return t;
  }
  return plateCache[Math.floor(Math.random() * plateCache.length)];
}

// Цвет кузова «#rrggbb» и буква покрытия: c — хром и золото, m — матовый, p — перламутр
export const hexOf = (color) => String(color || '').slice(0, 7);
export function applyPaint(paint, color) {
  if (!color) return ''; const f = String(color)[7] || ''; paint.color.set(hexOf(color));
  if (f === 'c') { paint.metalness = 1; paint.roughness = 0.13; paint.clearcoat = 0.6; paint.envMapIntensity = 1.5; paint.map = null; }
  else if (f === 'm') { paint.metalness = 0.25; paint.roughness = 0.72; paint.clearcoat = 0; paint.envMapIntensity = 0.8; }
  else if (f === 'p') { paint.metalness = 0.55; paint.roughness = 0.22; paint.iridescence = 1; paint.iridescenceIOR = 1.6; paint.iridescenceThicknessRange = [180, 420]; paint.envMapIntensity = 1.35; }
  return f;
}

export function createCarModel(model, color) {
  const g = A.cars[carKey(model)];
  if (!g) return null;
  const root = g.scene.clone(true), gta = root.children[0].userData;
  const paint = new THREE.MeshPhysicalMaterial();
  let paintSet = false, plateMat = null;
  const kit = root.getObjectByName('kit'); if (kit) kit.visible = false; // детали для аварий, см. carparts.js
  const wheels = [], front = [], sirenMats = [], rotors = [];
  root.traverse((o) => {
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
        if (/Siren/i.test(m?.name || '')) { const own = m.clone(); sirenMats.push(own); return own; }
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
  if (gta.matt) { paint.clearcoat = 0; paint.roughness = 0.75; paint.envMapIntensity = 0.7; } // рабочие машины с картинкой на кузове не блестят
  const finish = applyPaint(paint, color);
  const hsl = paint.color.getHSL({});
  if (!finish) paint.metalness = gta.matt ? 0.05 : hsl.l > 0.55 ? 0.15 : hsl.s < 0.15 ? 0.6 : 0.45;
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.add(root);
  group.add(body);
  const radius = wheels[0]?.parent?.position.y;
  const rollingRadius = radius > 0.18 && radius < 0.7 ? radius : 0.34;
  const spot = (p) => (p ? { x: p[0], y: p[1], z: p[2] } : null);
  return { group, body, root, wheels, front, sirenMats, paint, rollingRadius: gta.radius || rollingRadius, seat: spot(gta.seat), back: spot(gta.back), engine: spot(gta.engine), cap: spot(gta.cap), gta: gta.gta, rotors };
}
