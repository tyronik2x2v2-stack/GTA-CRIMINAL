// Загрузка 3D-ресурсов (GLB-модели, текстуры, HDR) и создание экземпляров.
import * as THREE from '../lib/three.module.min.js';
import { GLTFLoader } from '../lib/addons/loaders/GLTFLoader.js';
import { RGBELoader } from '../lib/addons/loaders/RGBELoader.js';
import * as SkeletonUtils from '../lib/addons/utils/SkeletonUtils.js';
import { facade as buildFacadeTexture } from './textures.js';

export const A = { chars: {}, clips: {}, cars: {}, city: {}, tex: {}, hdr: {}, lightMats: new Set() };

const MANIFEST = {
  chars: ['man', 'woman', 'police', 'bomzh', 'cop', 'gang_north', 'gang_south', 'medic', 'fbi', 'army', 'mafia', 'reporter', 'gov', 'gang_east', 'fire', 'civ_hoodie', 'civ_suit', 'civ_sport', 'civ_worker', 'civ_leather', 'civ_street', 'civ_track', 'civ_biz', 'civ_plaid', 'civ_flannel', 'w_student', 'w_business', 'w_fashion', 'w_surfer', 'w_homeless', 'civ_bomber', 'civ_trackjkt', 'civ_denim', 'civ_polo', 'civ_summer', 'civ_dandy', 'civ_brownleather', 'fbi_csgo'],
  cars: ['sedan', 'hatch', 'suv', 'muscle', 'van', 'scooter', 'sport', 'taxi', 'police', 'pickup', 'lux', 'moto', 'm5f90', 'humvee', 'roadster', 'rally', 'safari'],
  city: ['props', 'handprops', 'building_nyc', 'building_japanese', 'car_black'],
};

const loader = new GLTFLoader();
const texLoader = new THREE.TextureLoader();
const IS_IOS_NATIVE = typeof window !== 'undefined' && (window.location?.protocol === 'app:' || !!window.webkit?.messageHandlers?.vx);

export async function loadAssets(onProgress, renderer) {
  const jobs = [];
  jobs.push(['anims', 'assets/chars/anims.glb', (g) => (A.animsGltf = g)]);
  for (const c of MANIFEST.chars) {
    const path = c === 'fbi_csgo' ? 'assets/csgo_blue_fbi_skinned.glb' : `assets/chars/${c}.glb`;
    jobs.push(['char', path, (g) => (A.chars[c] = g)]);
  }
  for (const c of MANIFEST.cars) {
    const path = c === 'humvee'
      ? 'assets/fbi_humvee_mobile.glb'
      : `assets/cars/${c === 'm5f90' ? 'bmw_f90_m5_mobile_24mb.glb' : `${c}.glb`}`;
    jobs.push(['car', path, (g) => (A.cars[c] = g)]);
  }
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
        t.anisotropy = renderer ? Math.min(IS_IOS_NATIVE ? 2 : 16, renderer.capabilities.getMaxAnisotropy()) : (IS_IOS_NATIVE ? 2 : 8);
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
  // На iOS декодирование GLB/HDR/текстур в нескольких потоках одновременно
  // создаёт высокий пик памяти; два загрузчика уменьшают риск завершения WKWebView.
  const queue = [...jobs];
  const workers = IS_IOS_NATIVE ? 2 : 4;
  await Promise.all(Array.from({ length: workers }, async () => { while (queue.length) await step(queue.shift()); }));
  const facadeSet = [
    ['facade0', '#78828d', '#263f55', '#c2cbd1', 1],
    ['facade1', '#9b8068', '#1c3445', '#d2c2ad', 0],
    ['facade2', '#b4a58f', '#263a4a', '#d9d0c2', 2],
    ['facade3', '#5d6874', '#162c3e', '#9caab4', 4],
    ['facade4', '#b5b9b8', '#243b4d', '#e0ded7', 3],
    ['facade5', '#777b82', '#1d3447', '#c5c9c8', 0],
    ['house0', '#b49a7b', '#273a4a', '#e0d1b9', 3],
    ['house1', '#8e9a9e', '#233b4b', '#d2d6d2', 2],
    ['house2', '#a77e68', '#1d3444', '#ddc8b0', 0],
    ['store', '#687783', '#10283a', '#c8d1d6', 1],
  ];
  for (const [name, wall, glass, frame, style] of facadeSet) {
    const pair = buildFacadeTexture(wall, glass, frame, style, name.startsWith('house'));
    A.tex[name]?.dispose?.(); A.tex[name] = pair.map;
    A.tex[name + '_e']?.dispose?.(); A.tex[name + '_e'] = pair.emissive;
  }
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
      if (/Outfit_Top|^Civ\w+_Top$/.test(n)) c = look.top;
      else if (/Outfit_Bottom|^Civ\w+_Bottom$/.test(n)) c = look.bottom;
      else if (n === 'CapGrey') c = look.cap;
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
  const bmw = A.cars.m5f90;
  if (bmw && !bmw.scene.userData.vxBMWRigged) {
    bmw.scene.updateMatrixWorld(true);
    prepareBMWDriverDoor(bmw.scene);
    prepareBMWWheels(bmw.scene);
    prepareBMWDamage(bmw.scene);
    bmw.scene.userData.vxBMWRigged = true;
  }
}


function geometryInRoot(mesh, root) {
  const g = mesh.geometry.clone();
  root.updateMatrixWorld(true);
  const matrix = new THREE.Matrix4().copy(root.matrixWorld).invert().multiply(mesh.matrixWorld);
  g.applyMatrix4(matrix);
  return g.index ? g.toNonIndexed() : g;
}
function splitTriangles(source, groups, pivot = null) {
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(source.attributes)) {
    const values = new attr.array.constructor(groups.length * attr.itemSize);
    let k = 0;
    for (const id of groups) for (let c = 0; c < attr.itemSize; c++) {
      let v = attr.array[id * attr.itemSize + c];
      if (name === 'position' && pivot) v -= c === 0 ? pivot.x : c === 1 ? pivot.y : pivot.z;
      values[k++] = v;
    }
    out.setAttribute(name, new THREE.BufferAttribute(values, attr.itemSize, attr.normalized));
  }
  out.computeBoundingSphere();
  return out;
}
function makeRigMesh(source, geometry, suffix) {
  const m = new THREE.Mesh(geometry, source.material);
  m.name = source.name + suffix;
  m.castShadow = source.castShadow; m.receiveShadow = source.receiveShadow;
  m.frustumCulled = false; return m;
}
function extractDoorSurface(root, mesh, pivot, predicate) {
  const source = geometryInRoot(mesh, root), p = source.getAttribute('position');
  const body = [], door = [];
  for (let i = 0; i + 2 < p.count; i += 3) {
    const ax=p.getX(i), ay=p.getY(i), az=p.getZ(i);
    const bx=p.getX(i+1), by=p.getY(i+1), bz=p.getZ(i+1);
    const cx=p.getX(i+2), cy=p.getY(i+2), cz=p.getZ(i+2);
    const abx=bx-ax, aby=by-ay, abz=bz-az, acx=cx-ax, acy=cy-ay, acz=cz-az;
    const nx=aby*acz-abz*acy, ny=abz*acx-abx*acz, nz=abx*acy-aby*acx;
    const nl=Math.hypot(nx,ny,nz)||1;
    const c={x:(ax+bx+cx)/3,y:(ay+by+cy)/3,z:(az+bz+cz)/3};
    (predicate(c,nx/nl) ? door : body).push(i,i+1,i+2);
  }
  if (door.length < 60) return false;
  mesh.parent?.remove(mesh);
  if (body.length) root.add(makeRigMesh(mesh,splitTriangles(source,body),'_body'));
  pivot.add(makeRigMesh(mesh,splitTriangles(source,door,pivot.position),'_door'));
  return true;
}
function prepareBMWDamage(root) {
  const candidates=[];
  root.traverse(o=>{
    if(!o.isMesh || !/^Carpaint$/i.test(o.material?.name||'')) return;
    let p=o.parent, insideRig=false;
    while(p && p!==root){if(p.userData?.vxWheelPivot || p.userData?.vxDriverDoor) insideRig=true;p=p.parent;}
    if(!insideRig)candidates.push(o);
  });
  for(const mesh of candidates){
    const source=geometryInRoot(mesh,root);
    source.computeBoundingBox();
    const replacement=makeRigMesh(mesh,source,'_damageable');
    replacement.userData.vxDamageable=true;
    mesh.parent?.remove(mesh);
    root.add(replacement);
  }
}
function prepareBMWDriverDoor(root) {
  const pivot=new THREE.Group();
  pivot.name='VX_BMW_F90_DRIVER_DOOR';
  pivot.position.set(0.78,0.62,0.68);
  pivot.userData.vxDriverDoor=true;
  const candidates=[];
  root.traverse(o=>{if(o.isMesh && /^(Carpaint|EXt_GLASS)$/i.test(o.material?.name||''))candidates.push(o);});
  let parts=0;
  for(const mesh of candidates){
    if(/^Carpaint$/i.test(mesh.material?.name||'')) {
      parts+=extractDoorSurface(root,mesh,pivot,(c,n)=>c.x>0.78&&n>0.78&&c.y>0.36&&c.y<0.99&&c.z>-.55&&c.z<.72);
    } else {
      parts+=extractDoorSurface(root,mesh,pivot,(c,n)=>c.x>0.78&&n>0.35&&c.y>0.83&&c.y<1.30&&c.z>-.55&&c.z<.72);
    }
  }
  if(parts){root.add(pivot);root.updateMatrixWorld(true);}
}
function prepareBMWWheels(root) {
  const candidates=[];
  root.traverse(o=>{if(o.isMesh&&/(Rim_Blurred|rimsiulver|M_Rim_|EXT_Tyre|Brake_Disk)/i.test(o.name))candidates.push(o);});
  const tire=candidates.find(o=>/EXT_Tyre/i.test(o.name));
  if(!tire)return;
  const tg=geometryInRoot(tire,root),p=tg.getAttribute('position'),points=[];
  let minX=Infinity,maxX=-Infinity,minZ=Infinity,maxZ=-Infinity;
  for(let i=0;i+2<p.count;i+=3){
    const x=(p.getX(i)+p.getX(i+1)+p.getX(i+2))/3;
    const y=(p.getY(i)+p.getY(i+1)+p.getY(i+2))/3;
    const z=(p.getZ(i)+p.getZ(i+1)+p.getZ(i+2))/3;
    points.push({x,y,z});minX=Math.min(minX,x);maxX=Math.max(maxX,x);minZ=Math.min(minZ,z);maxZ=Math.max(maxZ,z);
  }
  let centers=[{x:minX,z:minZ},{x:maxX,z:minZ},{x:minX,z:maxZ},{x:maxX,z:maxZ}];
  for(let it=0;it<24;it++){
    const sums=centers.map(()=>({x:0,y:0,z:0,n:0}));
    for(const pt of points){
      let nearest=0,best=Infinity;
      centers.forEach((c,k)=>{const d=(pt.x-c.x)**2+(pt.z-c.z)**2;if(d<best){best=d;nearest=k;}});
      const s=sums[nearest];s.x+=pt.x;s.y+=pt.y;s.z+=pt.z;s.n++;
    }
    centers=sums.map(s=>s.n?{x:s.x/s.n,y:s.y/s.n,z:s.z/s.n,n:s.n}:{x:0,y:0,z:0,n:0});
  }
  if(centers.some(c=>c.n<20))return;
  const pivots=centers.map((c,k)=>{const g=new THREE.Group();g.name='VX_BMW_WHEEL_STEER_'+k;g.position.set(c.x,c.y,c.z);g.userData.vxWheelPivot=true;g.userData.vxFrontWheel=c.z>0;const spin=new THREE.Group();spin.name='VX_BMW_WHEEL_SPIN_'+k;spin.userData.vxWheelSpin=true;g.add(spin);g.userData.vxSpinGroup=spin;return g;});
  for(const mesh of candidates){
    const source=geometryInRoot(mesh,root),v=source.getAttribute('position'),buckets=pivots.map(()=>[]);
    for(let i=0;i+2<v.count;i+=3){
      const x=(v.getX(i)+v.getX(i+1)+v.getX(i+2))/3,z=(v.getZ(i)+v.getZ(i+1)+v.getZ(i+2))/3;
      let nearest=0,best=Infinity;
      centers.forEach((c,k)=>{const d=(x-c.x)**2+(z-c.z)**2;if(d<best){best=d;nearest=k;}});
      buckets[nearest].push(i,i+1,i+2);
    }
    mesh.parent?.remove(mesh);
    buckets.forEach((ids,k)=>{if(ids.length)pivots[k].userData.vxSpinGroup.add(makeRigMesh(mesh,splitTriangles(source,ids,centers[k]),'_part'));});
  }
  pivots.forEach(g=>root.add(g));root.updateMatrixWorld(true);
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

export function createCarModel(model, color) {
  const g = A.cars[model];
  if (!g) return null;
  const root = g.scene.clone(true);
  const paint = new THREE.MeshPhysicalMaterial();
  let paintSet = false, plateMat = null;
  const wheels = [], front = [], sirenMats = [];
  let doorPivot = null;
  root.traverse((o) => {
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
        if (/Siren/i.test(m?.name || '') || humveeBeacon) {
          const own = m.clone();
          if (humveeBeacon) { own.name = 'SirenBlue'; own.emissive?.set(0x185bff); own.emissiveIntensity = 0; }
          sirenMats.push(own); return own;
        }
        if (/HeadLight|TailLight|TaxiSign/i.test(m?.name || '')) A.lightMats.add(m);
        return m;
      });
      if (Array.isArray(o.material)) o.material = ownMats;
      else if (ownMats[0] !== o.material) o.material = ownMats[0];
    }
    if (model === 'm5f90' && o.userData?.vxWheelSpin) {
      wheels.push(o);
    } else if (model === 'm5f90' && o.userData?.vxWheelPivot) {
      if (o.userData.vxFrontWheel) front.push(o);
    } else if (model === 'm5f90' && o.userData?.vxDamageable) {
      o.geometry=o.geometry.clone();
      o.geometry.computeBoundingBox();
      o.userData.vxOriginalPositions=new Float32Array(o.geometry.attributes.position.array);
    } else if (model !== 'm5f90' && /^wheel_[A-Z]+$/.test(o.name)) {
      const spin = o.children.find((c) => /_spin$/.test(c.name)) || o;
      wheels.push(spin); if (/^wheel_F/.test(o.name)) front.push(o);
    }
    if (o.name === 'driver_door' || o.userData?.vxDriverDoor) doorPivot = o;
  });
  // автомобильная эмаль: металлик под лаком (clearcoat) с отражениями окружения
  paint.clearcoat = 1;
  paint.clearcoatRoughness = 0.06;
  paint.roughness = 0.34;
  paint.envMapIntensity = 1.15;
  if (color) paint.color.set(color);
  const hsl = paint.color.getHSL({});
  paint.metalness = hsl.l > 0.55 ? 0.15 : hsl.s < 0.15 ? 0.6 : 0.45;
  const group = new THREE.Group();
  const body = new THREE.Group();
  body.add(root);
  group.add(body);
  const damageMeshes=[];
  if(model==='m5f90') root.traverse(o=>{if(o.isMesh&&o.userData?.vxDamageable)damageMeshes.push(o);});
  return { group, body, root, wheels, front, sirenMats, paint, doorPivot, damageMeshes };
}
