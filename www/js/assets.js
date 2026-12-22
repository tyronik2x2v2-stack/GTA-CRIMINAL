// Загрузка 3D-ресурсов (GLB-модели, текстуры, HDR) и создание экземпляров.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { gradeTexture } from './textures.js';
import { GLTFLoader } from '../lib/addons/loaders/GLTFLoader.js';
import { RGBELoader } from '../lib/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from '../lib/addons/utils/SkeletonUtils.js';

export const A = { chars: {}, clips: {}, cars: {}, city: {}, tex: {}, hdr: {}, lightMats: new Set() };

const MANIFEST = {
  chars: ['man', 'woman', 'police', 'bomzh', 'cop', 'gang_north', 'gang_south', 'medic', 'fbi', 'army', 'mafia', 'reporter', 'gov', 'gang_east', 'fire', 'civ_hoodie', 'civ_suit', 'civ_sport', 'civ_worker', 'civ_leather', 'civ_street', 'civ_track', 'civ_biz', 'civ_plaid', 'civ_flannel', 'w_student', 'w_business', 'w_fashion', 'w_surfer', 'w_homeless', 'civ_bomber', 'civ_trackjkt', 'civ_denim', 'civ_polo', 'civ_summer', 'civ_dandy', 'civ_brownleather'],
  cars: ['sedan', 'hatch', 'suv', 'muscle', 'van', 'scooter', 'sport', 'taxi', 'police', 'pickup', 'lux', 'moto', 'm5f90', 'humvee'],
  // Большие импортированные модели пропускаются на устройствах с крайне малым запасом памяти.
  city: ['props', 'handprops', 'building_nyc', 'building_japanese', 'car_black'],
};

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

export async function loadAssets(onProgress, renderer) {
  const jobs = [];
  jobs.push(['anims', 'assets/chars/anims.glb', (g) => (A.animsGltf = g)]);
  for (const c of MANIFEST.chars) jobs.push(['char', `assets/chars/${c}.glb`, (g) => (A.chars[c] = g)]);
  for (const c of MANIFEST.cars) jobs.push(['car', `assets/cars/${c}.glb`, (g) => (A.cars[c] = g)]);
  const lowMemoryDevice = typeof navigator !== 'undefined' && (Number(navigator.deviceMemory) || 4) <= 2;
  const lowCoreDevice = typeof navigator !== 'undefined' && (Number(navigator.hardwareConcurrency) || 4) <= 2;
  const skipLargeCityAssets = lowMemoryDevice || lowCoreDevice;
  for (const c of MANIFEST.city) {
    if (skipLargeCityAssets && ['building_nyc', 'building_japanese', 'car_black'].includes(c)) continue;
    jobs.push(['city', `assets/city/${c}.glb`, (g) => (A.city[c] = g)]);
  }
  const texList = ['asphalt', 'asphalt_n', 'asphalt_plain', 'crosswalk', 'sidewalk', 'sidewalk_n', 'grass', 'dirt', 'concrete', 'roof'];
  for (const t of texList) jobs.push(['tex', `assets/tex/${t}.jpg`, (x) => (A.tex[t] = x)]);
  for (const f of ['facade0', 'facade1', 'facade2', 'facade3', 'facade4', 'facade5', 'house0', 'house1', 'house2', 'store']) {
    jobs.push(['tex', `assets/tex/${f}.jpg`, (x) => (A.tex[f] = x)]);
    jobs.push(['tex', `assets/tex/${f}_e.jpg`, (x) => (A.tex[f + '_e'] = x)]);
  }
  for (let k = 0; k < 4; k++) jobs.push(['tex', `assets/tex/graffiti${k}.png`, (x) => (A.tex['graffiti' + k] = x)]);
  jobs.push(['hdr', 'assets/hdr/day.hdr', (x) => (A.hdr.day = x)]);
  jobs.push(['hdr', 'assets/hdr/night.hdr', (x) => (A.hdr.night = x)]);

  let done = 0;
  let failed = 0;
  const failedUrls = [];
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const loadRetry = async (load, url) => {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const target = attempt ? url + (url.includes('?') ? '&' : '?') + 'retry=' + attempt : url;
        return await load(target);
      } catch (e) {
        lastError = e;
        if (attempt < 2) await wait(500 * (attempt + 1));
      }
    }
    throw lastError;
  };
  const step = async ([kind, url, set]) => {
    try {
      if (kind === 'tex') {
        const t = await loadRetry((u) => texLoader.loadAsync(u), url);
        t.colorSpace = /_n\.(jpg|png)$/.test(url) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
        set(gradeTexture(t, url.split('/').pop().split('.')[0]));
      } else if (kind === 'hdr') {
        set(await loadRetry((u) => new RGBELoader().loadAsync(u), url));
      } else {
        const gltf = await loadRetry((u) => loader.loadAsync(u), url);
        gltf.scene?.traverse(o => {
          if (!o.isMesh) return;
          const materials = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of materials) if (m?.map) m.map = gradeTexture(m.map, kind);
        });
        set(gltf);
      }
    } catch (e) {
      failed++;
      failedUrls.push(url);
      console.warn('Не загружен ресурс после 3 попыток', url, e);
    }
    done++;
    onProgress?.(done / jobs.length, url);
  };
  // Ограниченная параллельность + повторные попытки защищают загрузку на нестабильной сети.
  const queue = [...jobs];
  const memory = typeof navigator !== 'undefined' ? Number(navigator.deviceMemory) || 4 : 4;
  const cores = typeof navigator !== 'undefined' ? Number(navigator.hardwareConcurrency) || 4 : 4;
  const concurrency = memory <= 2 ? 1 : memory <= 4 || cores <= 4 ? 2 : 4;
  await Promise.all(Array.from({ length: concurrency }, async () => { while (queue.length) await step(queue.shift()); }));
  if (failed) console.warn('Не удалось загрузить ресурсов:', failed, 'из', jobs.length, failedUrls);
  try { prepareCharacters(); } catch (e) { console.warn('Ошибка подготовки анимаций:', e); }
  try { prepareCars(); } catch (e) { console.warn('Ошибка подготовки транспорта:', e); }
  return { failed, total: jobs.length, failedUrls };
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
    const clips = {};
    for (const clip of src.animations) {
      if (clip.name === 'TPose') continue;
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
      if (c) { o.material = o.material.clone(); o.material.color.set(c); }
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
  group.add(root);
  return { group, root, mixer, actions, play, type, bones };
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
function prepareCars() {
  for (const g of Object.values(A.cars)) {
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

// Attachment points measured on the stock GLBs in body space (+Z forward).
// Half-width, nose, sill, lamp centre, deck/roof and rear axle clearance.
const fit = {
  sport:  [1.04, 2.23, .20, .42, .87, 1.04],
  muscle: [1.01, 2.43, .28, .60, .91, 1.08],
  sedan:  [.95, 2.31, .31, .55, .95, 1.02],
  taxi:   [.95, 2.31, .31, .55, .95, 1.02],
  police: [.95, 2.31, .31, .55, .95, 1.02],
  lux:    [.99, 2.58, .31, .59, 1.00, 1.18],
  hatch:  [.91, 1.99, .30, .55, 1.44, .86],
  suv:    [1.02, 2.41, .48, .74, 1.82, 1.06],
  pickup: [1.03, 2.63, .52, .75, 1.79, 1.18],
  van:    [1.05, 2.65, .38, .73, 2.36, 1.16],
};
const packages = new Map();
const graphite = new THREE.MeshStandardMaterial({name:'Aero',color:0x252b32,metalness:0.45,roughness:0.32});
const satin = new THREE.MeshStandardMaterial({name:'Brightwork',color:0xbac5cd,metalness:0.84,roughness:0.24});
function bodyKit(model) {
  if (packages.has(model)) return packages.get(model).clone();
  const [w,z,y,lamp,deck,span] = fit[model];
  const sport = model === 'sport' || model === 'muscle';
  const utility = ['suv','pickup','van'].includes(model);
  const dark = [], bright = [];
  const box = (list,x,h,d,a,b,c,angle=0) =>
    list.push(new THREE.BoxGeometry(a,b,c).rotateX(angle).translate(x,h,d));
  const bar = (list,x,h,d,r,len) =>
    list.push(new THREE.CylinderGeometry(r,r,len,12).rotateX(Math.PI/2).translate(x,h,d));
  const lip = (h,d,width,depth) => {
    const outline = new THREE.Shape();
    outline.moveTo(-width,0);
    outline.quadraticCurveTo(0,-depth*0.5,width,0);
    outline.lineTo(width,depth*0.55);
    outline.quadraticCurveTo(0,depth*1.45,-width,depth*0.55);
    outline.closePath();
    dark.push(new THREE.ExtrudeGeometry(outline,{depth:.025,bevelSize:.009,bevelThickness:.009,
      bevelSegments:2,curveSegments:10}).rotateX(-Math.PI/2).translate(0,h,d));
  };
  // Recessed grille with individually modelled blades and a lower splitter.
  const grille = model === 'lux' ? .91 : sport ? .69 : .78;
  box(dark,0,lamp,z-.018,grille,.176,.115);
  for (let i=-2;i<=2;i++) box(i===2 || !sport ? bright : dark,0,lamp+i*.034,z+.044,grille-.04,.009,.021);
  lip(y-.035,z+.035,w*.87,.28);
  for (const s of [-1,1]) {
    box(dark,s*(w-.045),y,z*.005,.16,.105,span*2.02);
    box(bright,s*(w+.028),y+.028,0,.024,.017,span*1.94);
    // Twin-wall exhaust tips and lower rear valance.
    for (let i=0;i<(sport || model==='lux' ? 2 : 1);i++) {
      const x=s*(w*.61-i*.135);
      bar(bright,x,y+.015,-z+.05,.061,.29);
      bar(dark,x,y+.015,-z-.098,.049,.01);
    }
    if (utility) {
      bar(bright,s*w,y-.065,0,.048,span*2.1);
      for (const k of [-1,1]) box(dark,s*w*.89,y-.055,k*span*.72,.27,.048,.10);
    }
    if (model==='suv' || model==='van') {
      const mid=model==='suv'?-.55:-.38;
      for(const k of [-1,1]) box(dark,s*.59,deck,k*.93+mid,.085,.22,.16);
      bar(bright,s*.59,deck+.105,mid,.034,2.19);
    }
  }
  box(dark,0,y+.042,-z+.074,w*1.59,.138,.17);
  if (sport || model==='hatch') {
    const rear = -z*.87;
    for (const s of [-1,1]) {
      box(dark,s*.46,deck+.055,rear,.043,.25,.14,-.26);
      box(dark,s*.813,deck+.17,rear-.055,.025,.125,.29,-.12);
    }
    lip(deck+.154,rear+.052,.80,.235);
    for (let i=-2;i<=2;i++) box(dark,i*.173,y-.025,-z+.065,.029,.115,.31,.19);
  } else if (!utility) lip(deck-.012,-z*.855,w*.76,.18);
  if (model==='pickup') {
    for(const s of [-1,1]) box(dark,s*.76,1.32,-.68,.09,.88,.12,.30);
    box(dark,0,1.74,-.55,1.6,.09,.125);
  }
  const kit = new THREE.Group();
  for (const [parts, material] of [[dark,graphite],[bright,satin]]) {
    const mesh = new THREE.Mesh(mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g)), material);
    mesh.castShadow = mesh.receiveShadow = true;
    kit.add(mesh);
  }
  packages.set(model,kit);
  return kit.clone();
}

export function createCarModel(model, color) {
  const g = A.cars[model];
  if (!g) return null;
  const root = g.scene.clone(true);
  const paint = new THREE.MeshPhysicalMaterial();
  let paintSet = false, plateMat = null;
  const wheels = [], front = [], sirenMats = [], brakeLights = [];
  root.traverse((o) => {
    // Generic damage bakes a private copy on first impact. BMW damage edits in place.
    if (o.isMesh && model === 'm5f90') o.geometry = o.geometry.clone();
    if (o.isMesh && o.material?.name === 'Rim' && fit[model]) {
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
        if (m?.name === 'TailLight') {
          const own = m.clone();
          brakeLights.push({own, base: m});
          return own;
        }
        return m;
      });
      if (Array.isArray(o.material)) o.material = ownMats; else if (ownMats[0] !== o.material) o.material = ownMats[0];
    }
    if (/^wheel_[A-Z]+$/.test(o.name)) {
      const spin = o.children.find((c) => /_spin$/.test(c.name)) || o;
      wheels.push(spin);
      if (/^wheel_F/.test(o.name)) front.push(o);
    }
  });
  if (fit[model]) root.add(bodyKit(model));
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
  return { group, body, root, wheels, front, sirenMats, brakeLights, paint, rollingRadius };
}
