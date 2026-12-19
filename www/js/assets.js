// Загрузка 3D-ресурсов (GLB-модели, текстуры, HDR) и создание экземпляров.
import * as THREE from '../lib/three.module.min.js';
import { GLTFLoader } from '../lib/addons/loaders/GLTFLoader.js';
import { RGBELoader } from '../lib/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from '../lib/addons/utils/SkeletonUtils.js';

export const A = { chars: {}, clips: {}, cars: {}, city: {}, tex: {}, hdr: {}, lightMats: new Set() };

const MANIFEST = {
  chars: ['man', 'woman', 'police', 'bomzh', 'cop', 'gang_north', 'gang_south', 'medic', 'fbi', 'army', 'mafia', 'reporter', 'gov', 'gang_east', 'fire', 'civ_hoodie', 'civ_suit', 'civ_sport', 'civ_worker', 'civ_leather', 'civ_street', 'civ_track', 'civ_biz', 'civ_plaid', 'civ_flannel'],
  cars: ['sedan', 'hatch', 'suv', 'muscle', 'van', 'scooter', 'sport', 'taxi', 'police'],
  city: ['props', 'handprops'],
};

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();

export async function loadAssets(onProgress, renderer) {
  const jobs = [];
  jobs.push(['anims', 'assets/chars/anims.glb', (g) => (A.animsGltf = g)]);
  for (const c of MANIFEST.chars) jobs.push(['char', `assets/chars/${c}.glb`, (g) => (A.chars[c] = g)]);
  for (const c of MANIFEST.cars) jobs.push(['car', `assets/cars/${c}.glb`, (g) => (A.cars[c] = g)]);
  for (const c of MANIFEST.city) jobs.push(['city', `assets/city/${c}.glb`, (g) => (A.city[c] = g)]);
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
  const step = async ([kind, url, set]) => {
    try {
      if (kind === 'tex') {
        const t = await texLoader.loadAsync(url);
        t.colorSpace = /_n\.(jpg|png)$/.test(url) ? THREE.NoColorSpace : THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
        set(t);
      } else if (kind === 'hdr') {
        set(await new RGBELoader().loadAsync(url));
      } else {
        set(await loader.loadAsync(url));
      }
    } catch (e) {
      console.warn('Не загружен ресурс', url, e);
    }
    done++;
    onProgress?.(done / jobs.length, url);
  };
  // параллельно по 4
  const queue = [...jobs];
  await Promise.all([0, 1, 2, 3].map(async () => { while (queue.length) await step(queue.shift()); }));
  prepareCharacters();
  prepareCars();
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
  const sBones = {};
  sroot.traverse((o) => { sBones[baseName(o.name)] = o; });
  const sHips = findHips(sroot);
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
  const g = A.chars[type] || A.chars.man;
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
  const clips = A.clips[type] || A.clips.man;
  const actions = {};
  for (const [k, c] of Object.entries(clips)) actions[k] = mixer.clipAction(c);
  let current = null;
  const play = (name, fade = 0.25, speed = 1) => {
    const a = actions[name];
    if (!a) return;
    a.timeScale = speed;
    if (current === a) return;
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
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
      if (o.isMesh) {
        o.castShadow = true;
        if (o.material && /Glass/i.test(o.material.name)) { o.material.transparent = true; o.castShadow = false; }
      }
    });
  }
}

export function createCarModel(model, color) {
  const g = A.cars[model];
  if (!g) return null;
  const root = g.scene.clone(true);
  const paint = new THREE.MeshPhysicalMaterial();
  let paintSet = false;
  const wheels = [], front = [];
  root.traverse((o) => {
    if (o.isMesh && o.material?.name === 'Paint') {
      if (!paintSet) { paint.copy(o.material); paintSet = true; }
      o.material = paint;
    }
    if (o.isMesh && /HeadLight|TailLight|Siren|TaxiSign/.test(o.material?.name)) A.lightMats.add(o.material);
    if (/^wheel_[A-Z]+$/.test(o.name)) {
      const spin = o.children.find((c) => /_spin$/.test(c.name)) || o;
      wheels.push(spin);
      if (/^wheel_F/.test(o.name)) front.push(o);
    }
  });
  if (color) paint.color.set(color);
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.add(root);
  group.add(body);
  return { group, body, root, wheels, front, paint };
}
