// Процедурные 3D-модели: люди и транспорт.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { nameTexture } from './textures.js';
import { A, createCharacter, createCarModel, aimBone } from './assets.js';
import { randi, clamp } from './state.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...opts }));
  return matCache.get(key);
}


// ---------- Скины персонажей ----------
// model — базовая 3D-модель, look — цвета одежды (множители текстур) и тон кожи
export const SKINS = [
  { id: 0, name: 'Бомж', gender: 'm', model: 'bomzh', start: true, fallback: { model: 'man', look: { top: '#5a4a36', bottom: '#4a4434', shoes: '#3a3026', skin: 2 } } },
  { id: 1, name: 'Уличный', gender: 'm', model: 'civ_street', price: 800, fallback: { model: 'man', look: { top: '#3a3a3e', bottom: '#5a6a80', skin: 2 } } },
  { id: 2, name: 'Деловой', gender: 'm', model: 'civ_biz', price: 5000, fallback: { model: 'man', look: { top: '#2b3242', bottom: '#30343c', shoes: '#3a2a20', skin: 1 } } },
  { id: 3, name: 'Спортсмен', gender: 'm', model: 'civ_track', price: 1500, fallback: { model: 'man', look: { top: '#c23a3a', bottom: '#2a2a2e', skin: 3 } } },
  { id: 4, name: 'Работяга', gender: 'm', model: 'civ_plaid', price: 600, fallback: { model: 'man', look: { top: '#6b7a4a', bottom: '#4a4038', shoes: '#5a4030', skin: 2 } } },
  { id: 5, name: 'Студентка', gender: 'f', model: 'w_student', price: 1200, fallback: { model: 'woman', look: { top: '#ffffff' } } },
  { id: 6, name: 'Бизнесвумен', gender: 'f', model: 'w_business', price: 5000, fallback: { model: 'woman', look: { top: '#6a7a9a' } } },
  { id: 7, name: 'Модница', gender: 'f', model: 'w_fashion', price: 3000, fallback: { model: 'woman', look: { top: '#c48a9a' } } },
  { id: 8, name: 'Байкер', gender: 'm', model: 'civ_leather', price: 2500, fallback: { model: 'man', look: { top: '#1d1d1f', bottom: '#2d3a55', shoes: '#111111', skin: 1 } } },
  { id: 9, name: 'Сёрфер', gender: 'f', model: 'w_surfer', price: 1500, fallback: { model: 'woman', look: { top: '#9ac8c0' } } },
  { id: 10, name: 'Спецназ', gender: 'm', model: 'police', look: null, hidden: true, faction: 'swat' },
  { id: 11, name: 'Полицейский', gender: 'm', model: 'cop', hidden: true, faction: 'police', fallback: { model: 'man', look: { top: '#1c2a4a', bottom: '#151c2c', shoes: '#111111', skin: 1 } } },
  { id: 12, name: 'Банда «Северные»', gender: 'm', model: 'gang_north', hidden: true, faction: 'gang_north', fallback: { model: 'man', look: { top: '#2f6b32', bottom: '#2a2a2e', skin: 3 } } },
  { id: 13, name: 'Банда «Южные»', gender: 'm', model: 'gang_south', hidden: true, faction: 'gang_south', fallback: { model: 'man', look: { top: '#5a2a7a', bottom: '#2a2a2e', skin: 2 } } },
  { id: 14, name: 'Медик', gender: 'm', model: 'medic', hidden: true, faction: 'medic', fallback: { model: 'man', look: { top: '#a8c8e0', bottom: '#a8c8e0', skin: 0 } } },
  { id: 15, name: 'Горожанин', gender: 'm', model: 'civ_flannel', price: 400, fallback: { model: 'man', look: { top: '#8a95a8', bottom: '#3a4660', skin: 0 } } },
  { id: 16, name: 'Бездомная', gender: 'f', model: 'w_homeless', start: true, fallback: { model: 'woman', look: { top: '#7a6a50' } } },
  // организации
  { id: 17, name: 'Агент ФБР', gender: 'm', model: 'fbi_csgo', hidden: true, faction: 'fbi', fallback: { model: 'fbi', look: null } },
  { id: 18, name: 'Военный', gender: 'm', model: 'army', hidden: true, faction: 'army', fallback: { model: 'man', look: { top: '#4b5a32', bottom: '#4b5a32', shoes: '#2a2418', skin: 2 } } },
  { id: 19, name: 'Мафиози', gender: 'm', model: 'mafia', hidden: true, faction: 'mafia', fallback: { model: 'man', look: { top: '#111111', bottom: '#111111', shoes: '#0a0a0a', skin: 1 } } },
  { id: 20, name: 'Репортёр', gender: 'm', model: 'reporter', hidden: true, faction: 'news', fallback: { model: 'man', look: { top: '#c8b48a', bottom: '#3a4a6a', skin: 0 } } },
  { id: 21, name: 'Сотрудник правительства', gender: 'm', model: 'gov', hidden: true, faction: 'gov', fallback: { model: 'man', look: { top: '#5a5e66', bottom: '#4a4e56', shoes: '#1a1410', skin: 1 } } },
  { id: 22, name: 'Банда «Восточные»', gender: 'm', model: 'gang_east', hidden: true, faction: 'gang_east', fallback: { model: 'man', look: { top: '#d9480f', bottom: '#1f1f22', skin: 2 } } },
  { id: 23, name: 'Пожарный', gender: 'm', model: 'fire', hidden: true, faction: 'fire', fallback: { model: 'man', look: { top: '#2a3040', bottom: '#2a3040', shoes: '#111', skin: 2 } } },
  // гражданская одежда (магазин)
  { id: 24, name: 'Худи и джинсы', gender: 'm', model: 'civ_hoodie', price: 1800, fallback: { model: 'man', look: { top: '#4a4e58', bottom: '#2d3a55', skin: 3 } } },
  { id: 25, name: 'Офисный стиль', gender: 'm', model: 'civ_suit', price: 7000, fallback: { model: 'man', look: { top: '#3a4458', bottom: '#b8a888', skin: 0 } } },
  { id: 26, name: 'Спортивный костюм', gender: 'm', model: 'civ_sport', price: 2200, fallback: { model: 'man', look: { top: '#1d3a7a', bottom: '#1d3a7a', skin: 1 } } },
  { id: 27, name: 'Строитель', gender: 'm', model: 'civ_worker', price: 900, fallback: { model: 'man', look: { top: '#e8590c', bottom: '#3a4a6a', skin: 2 } } },
  { id: 28, name: 'Стиляга', gender: 'm', model: 'civ_dandy', price: 4000, fallback: { model: 'man', look: { top: '#7a1f2a', bottom: '#1f1f22', shoes: '#ffffff', skin: 0 } } },
  { id: 29, name: 'Летний', gender: 'm', model: 'civ_summer', price: 1000, fallback: { model: 'man', look: { top: '#e8e0c8', bottom: '#8a7a5a', skin: 3 } } },
  { id: 30, name: 'В кожанке', gender: 'm', model: 'civ_brownleather', price: 3500, fallback: { model: 'man', look: { top: '#2a1a12', bottom: '#202024', shoes: '#111', skin: 2 } } },
  { id: 31, name: 'Гламур', gender: 'f', model: 'woman', price: 8000, look: { top: '#e0b0c8' } },
  { id: 32, name: 'Спортсменка', gender: 'f', model: 'woman', price: 2000, look: { top: '#5a8ad8' } },
  { id: 33, name: 'Готика', gender: 'f', model: 'woman', price: 2500, look: { top: '#3a3a42' } },
  { id: 34, name: 'Кэжуал', gender: 'f', model: 'woman', price: 900, look: { top: '#c8a070' } },
  { id: 35, name: 'Бомбер и карго', gender: 'm', model: 'civ_bomber', price: 2800, fallback: { model: 'man', look: { top: '#3c4a36', bottom: '#5a5446', skin: 1 } } },
  { id: 36, name: 'Олимпийка', gender: 'm', model: 'civ_trackjkt', price: 1900, fallback: { model: 'man', look: { top: '#f2f2ee', bottom: '#1f2533', skin: 2 } } },
  { id: 37, name: 'Джинсовка', gender: 'm', model: 'civ_denim', price: 2400, fallback: { model: 'man', look: { top: '#5274a6', bottom: '#1d1d20', skin: 0 } } },
  { id: 38, name: 'Поло и шорты', gender: 'm', model: 'civ_polo', price: 1300, fallback: { model: 'man', look: { top: '#1f6e6a', bottom: '#d8c8a0', skin: 3 } } },
  { id: 39, name: 'Райдер', gender: 'm', model: 'civ_trackjkt', price: 2100, pack: '#ee592b', look: { top: '#79d5cd', bottom: '#9795be', cap: '#ffb060', skin: 2 } },
  { id: 40, name: 'Фотограф', gender: 'f', model: 'w_student', price: 1800, pack: '#e39e32', look: { top: '#96cedb' } },
  { id: 41, name: 'Уличный художник', gender: 'm', model: 'civ_hoodie', price: 2400, pack: '#15ac98', look: { top: '#efadbf', bottom: '#b7b8df', cap: '#93dfce', skin: 1 } },
  { id: 42, name: 'Путешественница', gender: 'f', model: 'w_surfer', price: 1500, pack: '#ad3758', look: { top: '#ffce96' } },
];
export const skinBy = (faction) => SKINS.find((s) => s.faction === faction);

// Реалистичная палитра для NPC
const NPC_TOPS = ['#2b3242', '#5a5a5e', '#7a2a2a', '#3a4a3a', '#c8b89a', '#ffffff', '#4a5a7a', '#8a6a4a', '#1f1f22', '#6a3a4a'];
const NPC_BOTTOMS = ['#2a3448', '#3a3a3e', '#5a4a3a', '#6a7280', '#202024', '#4a4a3a'];

export function makeHuman(skinId = 0, overrides = {}) {
  const s = SKINS[skinId % SKINS.length];
  let model = s.model;
  let look = s.look ? { ...s.look } : null;
  if (!A.chars[model] && s.fallback) { model = s.fallback.model; look = { ...s.fallback.look }; }
  if (overrides.random && model === 'man') {
    look = { top: NPC_TOPS[randi(0, NPC_TOPS.length - 1)], bottom: NPC_BOTTOMS[randi(0, NPC_BOTTOMS.length - 1)], skin: randi(0, 3) };
  } else if (overrides.random && model === 'woman') {
    look = { top: NPC_TOPS[randi(0, NPC_TOPS.length - 1)] };
  }
  if (overrides.random && model.startsWith('civ_')) {
    const tints = ['#fff4df', '#ebad95', '#8bd5be', '#b4c2f7', '#eab0d8'];
    look = { ...look, top: tints[randi(0, tints.length - 1)], bottom: tints[randi(0, tints.length - 1)], cap: NPC_TOPS[randi(0, NPC_TOPS.length - 1)], skin: randi(0, 3) };
  }
  const ch = createCharacter(model, look);
  if (s.pack) wearPack(ch, s.pack, s.gender === 'f');
  if (overrides.random) {
    ch.group.scale.setScalar(0.94 + Math.random() * 0.12);
    ch.mixer.setTime(Math.random() * 2);
  }
  ch.skin = s;
  ch.prop = null;
  ch.setProp = (name) => setHandProp(ch, name);
  ch.state = '';
  ch.group.traverse((o) => { if (o.isMesh && /Teeth|Beard/.test(o.name)) o.visible = false; });
  if (model === 'bomzh') dressBum(ch);
  return ch;
}

// Мягкий рюкзак с карманом и лямками. Вся фурнитура — один меш на персонажа.
const packModels = new Map();
function wearPack(ch, color, compact) {
  const spine = ch.bones.Spine2 || ch.bones.Spine1;
  if (!spine) return;
  if (!packModels.has(color)) {
    const parts = [];
    const add = (geo, tint) => {
      const c = new THREE.Color(tint);
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      parts.push(geo);
    };
    const pocket = (w, h, d, y, z, tint) => {
      const geo = new THREE.BoxGeometry(w, h, d, 6, 6, 4);
      const pos = geo.attributes.position;
      const point = new THREE.Vector3(), center = new THREE.Vector3();
      const r = Math.min(0.045, d / 2);
      const bounds = new THREE.Vector3(w / 2 - r, h / 2 - r, d / 2 - r);
      const min = bounds.clone().negate();
      for (let i = 0; i < pos.count; i++) {
        point.fromBufferAttribute(pos, i);
        center.copy(point).clamp(min, bounds);
        point.sub(center).setLength(r).add(center);
        pos.setXYZ(i, point.x, point.y + y, point.z + z);
      }
      geo.computeVertexNormals();
      add(geo, tint);
    };
    pocket(0.31, 0.42, 0.17, -0.04, -0.17, color);
    pocket(0.27, 0.17, 0.09, -0.14, -0.25, '#202433');
    add(new THREE.BoxGeometry(0.24, 0.012, 0.008).translate(0, -0.1, -0.296), '#eab959');
    for (const side of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        [0.1, 0.09, -0.17], [0.12, 0.18, -0.035], [0.13, 0.1, 0.11],
        [0.15, -0.06, 0.13], [0.17, -0.18, 0], [0.12, -0.21, -0.17],
      ].map(([x, y, z]) => new THREE.Vector3(x * side, y, z)));
      add(new THREE.TubeGeometry(curve, 16, 0.018, 6), '#252635');
      add(new THREE.BoxGeometry(0.094, 0.027, 0.01).rotateZ(side * 0.78).translate(side * 0.029, 0.055, -0.256), '#fff0bf');
    }
    const pack = new THREE.Mesh(mergeGeometries(parts), mat('#ffffff', { vertexColors: true }));
    pack.castShadow = true;
    packModels.set(color, pack);
  }
  ch.group.updateMatrixWorld(true);
  const pack = packModels.get(color).clone();
  if (compact) pack.scale.set(0.74, 0.86, 0.74);
  spine.getWorldPosition(pack.position);
  pack.position.y -= compact ? 0.035 : 0.045;
  pack.updateMatrixWorld(true);
  spine.attach(pack);
  ch.pack = pack;
}

// ---------- Бездомный: капюшон и табличка на шее ----------
function neckSignTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 200;
  const g = c.getContext('2d');
  g.fillStyle = '#8f6c43'; g.fillRect(0, 0, 256, 200);
  for (let i = 0; i < 60; i++) { g.fillStyle = `rgba(60,38,15,${Math.random() * 0.18})`; g.fillRect(Math.random() * 256, Math.random() * 200, Math.random() * 70, 2 + Math.random() * 3); }
  g.strokeStyle = 'rgba(50,30,10,0.5)'; g.lineWidth = 6; g.strokeRect(3, 3, 250, 194);
  g.fillStyle = '#16110c'; g.textAlign = 'center'; g.font = 'bold 44px "Comic Sans MS", "Marker Felt", cursive';
  g.save(); g.translate(128, 100); g.rotate(-0.05);
  g.fillText('ПОМОГИТЕ', 0, -32); g.fillText('НА ЕДУ', 0, 18); g.font = 'bold 30px "Comic Sans MS", cursive'; g.fillText('спасибо :)', 0, 64);
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
let BUM_MATS = null;
function dressBum(ch) {
  const b = ch.bones;
  if (!b.Head || !(b.Spine2 || b.Spine1)) return;
  if (!BUM_MATS) {
    BUM_MATS = {
      hood: new THREE.MeshStandardMaterial({ color: '#232838', roughness: 0.95, side: THREE.DoubleSide }),
      inner: new THREE.MeshStandardMaterial({ color: '#0c0d12', roughness: 1, side: THREE.BackSide }),
      card: new THREE.MeshStandardMaterial({ color: '#8f6c43', roughness: 1 }),
      face: new THREE.MeshStandardMaterial({ map: neckSignTexture(), roughness: 1 }),
      rope: new THREE.MeshStandardMaterial({ color: '#c9b48a', roughness: 1 }),
    };
  }
  // персонаж в позе покоя смотрит в +Z мира: собираем вещи в мировых координатах и прикрепляем к костям
  ch.group.updateMatrixWorld(true);
  const H = b.Head.getWorldPosition(new THREE.Vector3());
  // капюшон: сфера с вырезом спереди + накидка к плечам
  const hood = new THREE.Group();
  const open = 1.45; // ширина выреза для лица (рад)
  const top = 1.12; // макушка и лоб закрыты целиком, ниже — вырез для лица
  for (const geo of [new THREE.SphereGeometry(0.142, 20, 8, 0, Math.PI * 2, 0, top), new THREE.SphereGeometry(0.142, 20, 10, Math.PI / 2 + open / 2, Math.PI * 2 - open, top, 2.05 - top)]) {
    hood.add(new THREE.Mesh(geo, BUM_MATS.hood));
    const lin = new THREE.Mesh(geo, BUM_MATS.inner); lin.scale.setScalar(0.97); hood.add(lin);
  }
  const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.118, 0.19, 0.2, 20, 1, true, open / 2 + 0.25, Math.PI * 2 - open - 0.5), BUM_MATS.hood);
  cape.position.y = -0.14; cape.position.z = -0.025; hood.add(cape);
  hood.position.set(0, 0.075, 0.055);
  hood.scale.set(1, 1.08, 1.05);
  hood.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.userData.head = true; } });
  // табличка на верёвке
  const S = (b.Spine2 || b.Spine1).getWorldPosition(new THREE.Vector3());
  const sign = new THREE.Group();
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.22, 0.008), [BUM_MATS.card, BUM_MATS.card, BUM_MATS.card, BUM_MATS.card, BUM_MATS.face, BUM_MATS.card]);
  board.rotation.x = -0.05; sign.add(board);
  for (const sx of [-1, 1]) {
    const len = 0.26;
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, len, 4), BUM_MATS.rope);
    r.position.set(sx * 0.085, 0.11 + len / 2 * 0.92, -0.075);
    r.rotation.set(-0.6, 0, sx * 0.25);
    sign.add(r);
  }
  sign.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const place = (obj, pos, bone) => { obj.position.add(pos); obj.updateMatrixWorld(true); bone.attach(obj); };
  place(hood, H, b.Head);
  sign.position.set(0, -0.1, 0.215);
  place(sign, S, b.Spine2 || b.Spine1);
  ch.neckSign = true;
}


// ---------- Предметы в руках ----------
function signTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 176;
  const g = c.getContext('2d');
  g.fillStyle = '#b08a58'; g.fillRect(0, 0, 256, 176);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(80,50,20,${Math.random() * 0.15})`; g.fillRect(Math.random() * 256, Math.random() * 176, Math.random() * 60, 2); }
  g.fillStyle = '#1a1410'; g.font = 'bold 38px "Comic Sans MS", cursive'; g.textAlign = 'center';
  g.fillText('ПОМОГИТЕ', 128, 72); g.font = 'bold 30px "Comic Sans MS", cursive'; g.fillText('НА ЕДУ', 128, 120);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const PROP_CACHE = {};
// Оружие (низкополигональные модели): ствол смотрит вперёд (+Z), начало координат — у рукояти
const box = (w, h, d, m, x = 0, y = 0, z = 0, rx = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.x = rx; return o; };
const WEAPON_PROPS = {
  shotgun: () => {
    const g = new THREE.Group(), steel = mat('#232427', { metalness: 0.7, roughness: 0.35 }), wood = mat('#6b4423', { roughness: 0.7 });
    g.add(box(0.04, 0.05, 0.62, steel, 0, 0.04, 0.24), box(0.045, 0.035, 0.22, wood, 0, 0.0, 0.3), box(0.045, 0.1, 0.26, wood, 0, -0.02, -0.16, 0.2), box(0.03, 0.09, 0.04, wood, 0, -0.05, 0.0, -0.3));
    return g;
  },
  rifle: () => {
    const g = new THREE.Group(), dark = mat('#1d1f1c', { metalness: 0.6, roughness: 0.4 }), olive = mat('#3f4a2e', { roughness: 0.8 });
    g.add(box(0.05, 0.08, 0.42, dark, 0, 0.04, 0.1), box(0.022, 0.022, 0.28, dark, 0, 0.05, 0.44), box(0.045, 0.06, 0.2, olive, 0, 0.03, 0.28),
      box(0.035, 0.16, 0.06, dark, 0, -0.08, 0.14, 0.35), box(0.03, 0.1, 0.04, olive, 0, -0.05, -0.01, -0.3), box(0.045, 0.09, 0.22, olive, 0, 0.0, -0.2), box(0.03, 0.03, 0.1, dark, 0, 0.1, 0.08));
    return g;
  },
  smg: () => {
    const g = new THREE.Group(), dark = mat('#18191b', { metalness: 0.6, roughness: 0.35 });
    g.add(box(0.045, 0.07, 0.3, dark, 0, 0.04, 0.08), box(0.02, 0.02, 0.12, dark, 0, 0.05, 0.28), box(0.03, 0.18, 0.04, dark, 0, -0.08, 0.1), box(0.03, 0.1, 0.045, dark, 0, -0.04, -0.01, -0.25), box(0.015, 0.05, 0.14, dark, 0, 0.03, -0.12));
    return g;
  },
  taser: () => {
    const g = new THREE.Group();
    g.add(box(0.036, 0.05, 0.16, mat('#f2c200', { roughness: 0.5 }), 0, 0.035, 0.06), box(0.032, 0.1, 0.045, mat('#1c1c1c', { roughness: 0.8 }), 0, -0.02, 0, -0.25), box(0.03, 0.03, 0.02, mat('#222'), 0, 0.035, 0.15));
    return g;
  },
  bat: () => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.016, 0.85, 8), mat('#b8874d', { roughness: 0.6 }));
    m.position.y = 0.3; g.add(m);
    return g;
  },
};
function makeProp(name) {
  // сначала ищем модель из handprops.glb
  const src = A.city.handprops?.scene.getObjectByName(name);
  if (src) {
    const o = src.clone(true);
    o.position.set(0, 0, 0);
    o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    return o;
  }
  if (!PROP_CACHE[name]) {
    if (name === 'sign') {
      const g = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.38, 0.01), [mat('#9a7448'), mat('#9a7448'), mat('#9a7448'), mat('#9a7448'), new THREE.MeshStandardMaterial({ map: signTexture(), roughness: 0.95 }), mat('#9a7448')]);
      g.add(b); PROP_CACHE[name] = g;
    } else if (name === 'baton') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.6, 8), mat('#111111'));
      m.position.y = 0.22; const g = new THREE.Group(); g.add(m); PROP_CACHE[name] = g;
    } else if (name === 'phone') {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.01), mat('#151515', { metalness: 0.5, roughness: 0.3 }));
      const g = new THREE.Group(); g.add(m); PROP_CACHE[name] = g;
    } else if (name === 'pistol') {
      // пистолет: ствол смотрит вперёд (+Z), рукоять вниз
      const g = new THREE.Group();
      const dark = mat('#1c1d20', { metalness: 0.7, roughness: 0.35 });
      const slide = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.042, 0.2), dark); slide.position.set(0, 0.035, 0.07);
      const grip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.11, 0.05), mat('#2a2724', { roughness: 0.8 })); grip.position.set(0, -0.02, 0); grip.rotation.x = -0.25;
      const guard = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.06), dark); guard.position.set(0, 0.0, 0.04);
      g.add(slide, grip, guard); PROP_CACHE[name] = g;
    } else if (WEAPON_PROPS[name]) {
      PROP_CACHE[name] = WEAPON_PROPS[name]();
    } else if (name === 'bottle') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 10), new THREE.MeshStandardMaterial({ color: '#3a6a2a', roughness: 0.1, transparent: true, opacity: 0.8 }));
      m.position.y = 0.1; const g = new THREE.Group(); g.add(m); PROP_CACHE[name] = g;
    } else return null;
  }
  return PROP_CACHE[name].clone(true);
}

function setHandProp(h, name) {
  if (h.propName === name) return;
  if (h.prop) { h.group.remove(h.prop); h.prop = null; }
  h.propName = name || null;
  if (!name) return;
  const o = makeProp(name);
  if (!o) return;
  h.prop = o;
  h.group.add(o);
}

const _fwd = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _side = new THREE.Vector3();
const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3();

// Направить руку: плечо → направление d1, предплечье → d2 (s: 1 = левая, -1 = правая)
function arm(b, L, d1, d2) {
  aimBone(L ? b.LeftArm : b.RightArm, L ? b.LeftForeArm : b.RightForeArm, d1);
  aimBone(L ? b.LeftForeArm : b.RightForeArm, L ? b.LeftHand : b.RightHand, d2);
}
const LONG_GUNS = new Set(['rifle', 'shotgun', 'smg']);
// ключевые позы левой руки при перезарядке: [доля, плечо(f,u,sd), предплечье(f,u,sd)]
const RELOAD_SHORT = [
  [0, [0.75, -0.3, -0.3], [0.8, 0.2, -0.7]],
  [0.25, [0.15, -0.95, 0.25], [0.35, -0.7, 0.3]],
  [0.55, [0.6, -0.55, -0.15], [0.7, 0.15, -0.75]],
  [0.75, [0.7, -0.4, -0.25], [0.6, 0.45, -0.65]],
  [1, [0.75, -0.3, -0.3], [0.8, 0.2, -0.7]],
];
const RELOAD_LONG = [
  [0, [0.75, -0.35, -0.1], [1, -0.05, -0.45]],
  [0.22, [0.2, -0.95, 0.2], [0.4, -0.6, 0.3]],
  [0.5, [0.65, -0.6, -0.1], [0.85, 0.05, -0.5]],
  [0.65, [0.7, -0.5, -0.15], [0.8, 0.35, -0.45]],
  [0.82, [0.45, -0.5, -0.3], [0.3, 0.25, -0.9]],
  [1, [0.75, -0.35, -0.1], [1, -0.05, -0.45]],
];
const _k1 = new THREE.Vector3(), _k2 = new THREE.Vector3();
function keyArm(b, L, t, keys) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [t0, u0, f0] = keys[i], [t1, u1, f1] = keys[i + 1];
  let k = clamp((t - t0) / Math.max(1e-3, t1 - t0), 0, 1);
  k = k * k * (3 - 2 * k);
  const mix = (a, c, j) => a[j] + (c[j] - a[j]) * k;
  arm(b, L, V(_k1, mix(u0, u1, 0), mix(u0, u1, 1), mix(u0, u1, 2)), V(_k2, mix(f0, f1, 0), mix(f0, f1, 1), mix(f0, f1, 2)));
}
const V = (out, f, u, sd) => out.copy(_fwd).multiplyScalar(f).addScaledVector(_up, u).addScaledVector(_side, sd).normalize();
const _a = new THREE.Vector3(), _b = new THREE.Vector3();

// Анимация: клипы idle/walk/run + процедурные позы поверх
export function animateHuman(h, dt, t, speed, state = 'walk', entry = null) {
  if (h.pack) h.pack.visible = !['ride', 'enter', 'exit', 'sit', 'lie'].includes(state);
  const moving = speed > 0.2;
  const still = state === 'sit' || state === 'ride' || state === 'enter' || state === 'exit' || state === 'lie' || state === 'cuffed' && !moving || state === 'beg' || state === 'handsup' || state === 'tired';
  if (still) h.play('idle', 0.3, state === 'lie' ? 0.2 : 0.6);
  else if (!moving) h.play('idle', 0.3, 1);
  else if (speed > 4 && state !== 'carry' && state !== 'cuffed') h.play('run', 0.25, clamp(speed / 6, 0.7, 1.3));
  else h.play('walk', 0.25, clamp(speed / 1.7, 0.6, 1.5));
  h.mixer.update(dt);
  if (h.recoil) h.recoil = Math.max(0, h.recoil - dt * 5);
  h.root.position.y = 0;
  h.root.position.z = 0;
  h.root.rotation.x = 0;
  h.baseRy ??= h.root.rotation.y;
  h.root.rotation.y = h.baseRy;
  const b = h.bones;
  if (!b.RightArm) return;
  h.group.updateWorldMatrix(true, false);
  _fwd.set(0, 0, 1).transformDirection(h.group.matrixWorld);
  _side.crossVectors(_up, _fwd).normalize(); // влево
  // предмет в руке по умолчанию
  const wantProp = state === 'ride' || state === 'enter' ? null : state === 'beg' ? (h.neckSign ? null : 'sign') : state === 'baton' ? 'baton' : state === 'phone' ? 'phone' : state === 'aim' ? (h.weapon || 'pistol') : state === 'watch' ? null : h.userProp || null;
  if (h.propName !== wantProp) setHandProp(h, wantProp);
  switch (state) {
    case 'carry':
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0.8, -0.55, s * 0.15), V(_b, 1, 0.15, -s * 0.45));
      break;
    case 'ride':
    case 'enter': {
      if (entry?.bike) {
        arm(b, true, V(_a, 0.78, -0.28, 0.34), V(_b, 0.88, -0.12, -0.10));
        arm(b, false, V(_a, 0.78, -0.28, -0.34), V(_b, 0.88, -0.12, 0.10));
        h.root.rotation.x = -0.08;
        h.root.position.y = -0.22 + Math.sin(t * 1.3) * 0.006;
        break;
      }
      const { reach = 1, sit = 1, duck = 0, left = 1, right = 1, wheel = 1, pedals = false } = entry || {};
      h.root.rotation.x = 0.36 * duck - 0.08 * sit;
      h.root.position.y = -0.13 * duck + sit * (-0.22 + Math.sin(t * 1.3) * 0.006);
      for (const side of [1, -1]) {
        const L = side > 0;
        const lift = L ? left : right;
        const grip = L ? wheel : right;
        const extend = L ? reach : right;
        const lateral = L ? 0.12 + 0.65 * sit : -0.25;
        const mix = THREE.MathUtils.lerp;
        aimBone(L ? b.LeftArm : b.RightArm, L ? b.LeftForeArm : b.RightForeArm,
          V(_a, mix(0.65, 0.78, grip), mix(-0.45, -0.28, grip), mix(lateral, side * 0.34, grip)), extend);
        aimBone(L ? b.LeftForeArm : b.RightForeArm, L ? b.LeftHand : b.RightHand,
          V(_b, mix(0.65, 0.88, grip), -0.12, mix(lateral, -side * 0.1, grip)), extend);
        aimBone(L ? b.LeftUpLeg : b.RightUpLeg, L ? b.LeftLeg : b.RightLeg,
          V(_a, 1, (pedals ? 0.24 : -0.18) + 0.4 * Math.sin(Math.PI * lift), side * 0.13), lift);
        aimBone(L ? b.LeftLeg : b.RightLeg, L ? b.LeftFoot : b.RightFoot,
          V(_b, (pedals ? 1.28 : 0.65) * sit, -1, side * 0.06), lift);
      }
      break;
    }
    case 'exit':
      arm(b,true,V(_a,0.65,-0.45,0.42),V(_b,0.9,-0.15,0.22));
      arm(b,false,V(_a,0.55,-0.5,-0.34),V(_b,0.8,-0.25,-0.12));
      h.root.rotation.x=-0.18;
      break;
    case 'mine': {
      const a = Math.sin(t * 7);
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0.7, 0.2 + a * 0.75, s * 0.05), V(_b, 1, a * 0.9, -s * 0.3));
      aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.25 + a * 0.15, 1, 0), 0.6);
      break;
    }
    case 'wave':
      arm(b, false, V(_a, 0.2, 1, -0.55), V(_b, 0.15, 1, -0.15 + Math.sin(t * 9) * 0.35));
      break;
    case 'beg':
      // табличка перед грудью, слегка покачивается
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0.55, -0.75, s * 0.25), V(_b, 1, 0.55 + Math.sin(t * 2) * 0.05, -s * 0.35));
      aimBone(b.Neck, b.Head, V(_a, 0.25, 1, 0), 0.8);
      break;
    case 'tired': {
      // одышка: наклон вперёд, руки упираются в колени, грудь ходит от тяжёлого дыхания
      const br = Math.sin(t * 6.5);
      aimBone(b.Spine || b.Hips, b.Spine1 || b.Spine2, V(_a, 0.35 + br * 0.03, 1, 0), 0.9);
      aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.75 + br * 0.08, 1, 0), 0.9);
      aimBone(b.Neck, b.Head, V(_a, 0.9, 0.55 + br * 0.06, 0), 0.8);
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0.5, -0.85, s * 0.12), V(_b, 0.15, -1, -s * 0.06));
      break;
    }
    case 'handsup':
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0.1, 0.25, s * 1), V(_b, 0.1, 1, s * 0.1));
      break;
    case 'cuffed':
      for (const s of [1, -1]) arm(b, s > 0, V(_a, -0.45, -1, s * 0.25), V(_b, -1, -0.1, -s * 0.7));
      break;
    case 'punch': {
      // боксёрский удар по фазам: стойка → замах с поворотом корпуса → прямой удар → возврат в стойку
      const p = h.onceP ?? ((t * 2.2) % 1);
      const sd = h.punchSide || -1; // -1 правая рука, +1 левая
      const L = sd > 0;
      const ease = (x) => x * x * (3 - 2 * x);
      // ключевые позы ударной руки: [плечо f,u,side], [предплечье f,u,side]
      const guardU = [0.45, -0.8, sd * 0.28], guardF = [0.6, 0.75, -sd * 0.4];
      const backU = [-0.25, -0.8, sd * 0.5], backF = [0.75, 0.6, -sd * 0.15];
      const hitU = [1, 0.14, -sd * 0.06], hitF = [1, 0.1, -sd * 0.14];
      let a, c, k;
      if (p < 0.28) { k = ease(p / 0.28); a = guardU; c = backU; }
      else if (p < 0.5) { k = ease((p - 0.28) / 0.22); a = backU; c = hitU; }
      else { k = ease((p - 0.5) / 0.5); a = hitU; c = guardU; }
      const mix = (x, y, i) => x[i] + (y[i] - x[i]) * k;
      let fU = a, fF = c;
      const up = [mix(a, c, 0), mix(a, c, 1), mix(a, c, 2)];
      fU = up;
      const af = p < 0.28 ? guardF : p < 0.5 ? backF : hitF;
      const cf = p < 0.28 ? backF : p < 0.5 ? hitF : guardF;
      fF = [af[0] + (cf[0] - af[0]) * k, af[1] + (cf[1] - af[1]) * k, af[2] + (cf[2] - af[2]) * k];
      arm(b, L, V(_a, fU[0], fU[1], fU[2]), V(_b, fF[0], fF[1], fF[2]));
      // вторая рука держит блок у лица
      arm(b, !L, V(_a, 0.45, -0.8, -sd * 0.28), V(_b, 0.55, 0.8, sd * 0.42));
      // поворот корпуса: на замахе — в сторону ударной руки, на ударе — вкладывается плечом вперёд
      const twist = p < 0.28 ? -sd * 0.22 * ease(p / 0.28)
        : p < 0.5 ? -sd * 0.22 + sd * 0.55 * ease((p - 0.28) / 0.22)
        : sd * 0.33 * (1 - ease((p - 0.5) / 0.5));
      h.root.rotation.y = h.baseRy + twist;
      const lunge = p < 0.28 ? 0 : p < 0.5 ? ease((p - 0.28) / 0.22) : 1 - ease((p - 0.5) / 0.5);
      aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.12 + lunge * 0.22, 1, 0), 0.7);
      aimBone(b.Neck, b.Head, V(_a, 0.3, 1, 0), 0.6);
      h.root.position.y = -0.05;
      h.root.position.z = lunge * 0.12;
      break;
    }
    case 'baton': {
      const k = Math.sin(t * 10);
      arm(b, false, V(_a, 0.6, 0.3 + k * 0.6, -0.5), V(_b, 1, 0.6 * k, -0.1));
      break;
    }
    case 'phone':
      arm(b, false, V(_a, 0.2, -0.7, -0.5), V(_b, 0.25, 1, 0.55));
      break;
    case 'aim': {
      const kick = h.recoil > 0 ? h.recoil : 0;
      const long = LONG_GUNS.has(h.propName);
      const rp = h.reloadP ?? -1;
      if (rp >= 0) {
        // перезарядка: оружие у груди стволом вниз, левая рука достаёт новый магазин, вставляет и передёргивает затвор
        const r = Math.sin(rp * Math.PI) * 0.12;
        arm(b, false, V(_a, 0.55, -0.6, -0.35), V(_b, 1, 0.1 + r, 0.35));
        keyArm(b, true, rp, long ? RELOAD_LONG : RELOAD_SHORT);
        aimBone(b.Neck, b.Head, V(_a, 0.75, -0.55, 0.1), 0.6);
        aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.12, 1, 0), 0.5);
      } else if (long) {
        // винтовка/дробовик: приклад в плечо, правый локоть в сторону, левая рука держит цевьё
        arm(b, false, V(_a, 0.45, -0.25 + kick * 0.25, -0.62), V(_b, 1, 0.12 + kick * 0.5, 0.35));
        arm(b, true, V(_a, 0.9, -0.15 + kick * 0.2, -0.05), V(_b, 1, 0.08 + kick * 0.45, -0.38));
        aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.1 - kick * 0.25, 1, 0), 0.55);
        aimBone(b.Neck, b.Head, V(_a, 1, 0.05, -0.12), 0.55);
      } else {
        // пистолет: хват двумя руками, руки прямо вперёд; отдача подбрасывает кисти вверх
        arm(b, false, V(_a, 1, 0.08 + kick * 0.5, -0.12), V(_b, 1, 0.06 + kick * 1.1, -0.03));
        arm(b, true, V(_a, 0.85, -0.05 + kick * 0.3, -0.32), V(_b, 0.75, 0.05 + kick * 0.8, -0.65));
        aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.04 - kick * 0.12, 1, 0), 0.5);
        aimBone(b.Neck, b.Head, V(_a, 1, 0.15, 0), 0.5);
      }
      break;
    }
    case 'watch':
      // смотрит на наручные часы: левая рука перед грудью, голова опущена
      arm(b, true, V(_a, 0.5, -0.7, 0.2), V(_b, 0.45, 0.35, -0.85));
      aimBone(b.Neck, b.Head, V(_a, 0.8, -0.45, 0.15), 0.6);
      break;
    case 'ride':
      for (const s2 of [1, -1]) arm(b, s2 > 0, V(_a, 0.75, -0.45, s2 * 0.3), V(_b, 1, -0.2, -s2 * 0.05));
      // fallthrough → ноги как сидя
    case 'sit':
      h.root.position.y = -0.42;
      for (const s of [1, -1]) {
        const L = s > 0;
        aimBone(L ? b.LeftUpLeg : b.RightUpLeg, L ? b.LeftLeg : b.RightLeg, V(_a, 1, 0, s * 0.08));
        aimBone(L ? b.LeftLeg : b.RightLeg, L ? b.LeftFoot : b.RightFoot, _b.set(0, -1, 0).addScaledVector(_fwd, 0.1).normalize());
      }
      break;
    case 'lie':
      // лежит на спине
      h.root.rotation.x = -Math.PI / 2;
      h.root.position.y = 0.12;
      h.root.position.z = -0.9;
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0, -0.3, s * 1), V(_b, 0.3, -0.3, s * 1));
      break;
  }
  // ---- поверх клипов: наклон корпуса при беге и поза прыжка ----
  if (state === 'walk' || state === 'carry' || state === '') {
    if (h.air) {
      // в воздухе: колени подтянуты, руки чуть в стороны
      for (const s of [1, -1]) {
        const L = s > 0;
        aimBone(L ? b.LeftUpLeg : b.RightUpLeg, L ? b.LeftLeg : b.RightLeg, V(_a, L ? 0.75 : 0.35, -0.75, s * 0.08), 0.85);
        aimBone(L ? b.LeftLeg : b.RightLeg, L ? b.LeftFoot : b.RightFoot, V(_b, -0.35, -1, 0), 0.85);
        if (state !== 'carry') arm(b, L, V(_a, 0.25, -0.35, s * 0.9), V(_b, 0.5, 0.3, s * 0.6));
      }
    } else if (moving && speed > 4) {
      // бег: корпус подаётся вперёд, голова смотрит по ходу
      const k = clamp((speed - 4) / 3, 0, 1);
      aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.22 * k, 1, 0), 0.55);
      aimBone(b.Neck, b.Head, V(_a, 0.05, 1, 0), 0.5);
    }
  }
  // смена оружия: рука идёт от кобуры/спины вверх
  if (h.drawT > 0) {
    h.drawT = Math.max(0, h.drawT - dt);
    if (state === 'walk' || state === '' || state === 'aim') {
      const k = h.drawT / 0.4, e = 1 - k * k;
      arm(b, false, V(_a, 0.1 + e * 0.6, -1 + e * 0.6, -0.35 + k * 0.15), V(_b, 0.2 + e * 0.8, -0.6 + e * 0.7, 0.1));
    }
  }
  // позиционирование предмета по кисти
  if (h.prop) {
    const hand = b.RightHand;
    hand.getWorldPosition(_p1);
    if (state === 'beg' && b.LeftHand) { b.LeftHand.getWorldPosition(_p2); _p1.add(_p2).multiplyScalar(0.5); _p1.y += 0.12; }
    h.group.worldToLocal(_p1);
    h.prop.position.copy(_p1);
    h.prop.rotation.set(0, 0, 0);
    if (h.propName === 'baton') h.prop.rotation.x = 1.2;
    if (h.propName === 'phone') h.prop.rotation.set(0, Math.PI / 2, 0);
    if (state === 'aim' && (h.reloadP ?? -1) >= 0 && h.propName !== 'bat' && h.propName !== 'baton') h.prop.rotation.set(0.55, 0, 0.5 * Math.sin(h.reloadP * Math.PI));
    else if (h.propName === 'pistol' || h.propName === 'taser') h.prop.rotation.x = -(h.recoil || 0) * 0.8;
    else if (h.propName === 'bat') h.prop.rotation.x = 1.2;
    else if (WEAPON_PROPS[h.propName]) {
      // оружие в руке: при прицеливании — по линии взгляда, в покое — стволом вниз-вперёд
      h.prop.rotation.x = state === 'aim' ? -(h.recoil || 0) * 0.35 : 0.9;
    }
  }
}

// Табличка с ником над головой
export function makeNametag(name, id, color = '#ffffff', sub = '') {
  const t = nameTexture(`${name} [${id}]`, color, sub);
  const m = new THREE.SpriteMaterial({ map: t, depthTest: true, transparent: true });
  const s = new THREE.Sprite(m);
  s.scale.set(2.6, 0.65, 1);
  s.position.y = 2.35;
  s.renderOrder = 10;
  return s;
}

// ---------- Транспорт ----------
export const CAR_MODELS = {
  scooter: { name: 'Скутер «Шмель»', price: 0, maxSpeed: 16, accel: 7, kind: 'bike', len: 1.8, wid: 0.7, h: 1.1, seats: 1, tank: 15 },
  hatch:   { name: 'Хэтчбек «Город»', price: 8000, maxSpeed: 26, accel: 8, kind: 'car', len: 3.9, wid: 1.8, h: 1.45, seats: 4, tank: 45 },
  sedan:   { name: 'Седан «Комфорт»', price: 18000, maxSpeed: 31, accel: 9.5, kind: 'car', len: 4.6, wid: 1.9, h: 1.45, seats: 4, tank: 55 },
  suv:     { name: 'Внедорожник «Тайга»', price: 35000, maxSpeed: 30, accel: 9, kind: 'car', len: 4.8, wid: 2.05, h: 1.85, seats: 4, tank: 70 },
  sport:   { name: 'Спорткар «Молния»', price: 90000, maxSpeed: 44, accel: 15, kind: 'car', len: 4.4, wid: 1.95, h: 1.15, seats: 2, tank: 60 },
  muscle:  { name: 'Маслкар «Буйвол»', price: 55000, maxSpeed: 38, accel: 13, kind: 'car', len: 4.8, wid: 1.95, h: 1.3, seats: 2, tank: 65 },
  taxi:    { name: 'Такси', price: 0, maxSpeed: 30, accel: 9, kind: 'car', len: 4.6, wid: 1.9, h: 1.45, seats: 4, tank: 55, taxi: true },
  van:     { name: 'Фургон доставки', price: 0, maxSpeed: 24, accel: 6.5, kind: 'van', len: 5.4, wid: 2.1, h: 2.4, seats: 2, tank: 80 },
  police:  { name: 'Патрульная', price: 0, maxSpeed: 36, accel: 12, kind: 'car', len: 4.7, wid: 1.95, h: 1.45, seats: 4, tank: 60, police: true },
  moto:    { name: 'Мотоцикл «Стриж»', price: 24000, maxSpeed: 40, accel: 14, kind: 'bike', len: 2.1, wid: 0.75, h: 1.15, seats: 1, tank: 18 },
  pickup:  { name: 'Пикап «Ранчо»', price: 42000, maxSpeed: 31, accel: 9.5, kind: 'car', len: 5.3, wid: 2.05, h: 1.85, seats: 4, tank: 80 },
  lux:     { name: 'Седан «Премьер»', price: 150000, maxSpeed: 40, accel: 12, kind: 'car', len: 5.2, wid: 1.95, h: 1.5, seats: 4, tank: 75 },
  roadster: {
    name: 'Родстер «Бриз»', price: 64000, maxSpeed: 39, accel: 13.5, kind: 'car',
    len: 4.3, wid: 1.87, h: 1.34, seats: 2, tank: 48, wheelRadius: 0.315, pedals: true,
    driverSeat: { x: 0.35, y: -0.18, z: -0.47 }, driverCamera: { x: 0.35, y: 1.14, z: -0.22 },
  },
  rally: {
    name: 'Ралли «Импульс»', price: 47500, maxSpeed: 36, accel: 14, kind: 'car',
    len: 4.28, wid: 1.95, h: 1.66, seats: 4, tank: 50, wheelRadius: 0.33, pedals: true,
    driverSeat: { x: 0.37, y: -0.15, z: -0.46 }, driverCamera: { x: 0.37, y: 1.21, z: -0.2 },
  },
  safari: {
    name: 'Внедорожник «Бархан»', price: 79000, maxSpeed: 32, accel: 10, kind: 'car',
    len: 4.94, wid: 2.18, h: 2.22, seats: 4, tank: 90, wheelRadius: 0.424, pedals: true,
    driverSeat: { x: 0.4, y: 0.1, z: -0.23 }, driverCamera: { x: 0.4, y: 1.54, z: 0.01 },
    driverDoor: { x: 1.58, z: -0.18 },
  },
  m5f90:   { name: 'BMW M5 F90', price: 320000, maxSpeed: 58, accel: 18.5, kind: 'car', len: 4.96, wid: 1.94, h: 1.47, seats: 5, tank: 68 },
  humvee:  { name: 'Служебный внедорожник ФБР', price: 0, maxSpeed: 32, accel: 9, kind: 'car', len: 4.8, wid: 2.69, h: 1.825, seats: 4, tank: 80, police: true },
};

export const CAR_COLORS = ['#9e1b1b', '#1d4f91', '#2f5d3a', '#d4a017', '#e8e8e8', '#1c2530', '#4a2a5a', '#c25a12', '#7d8288', '#0d0d0f', '#1b6b66', '#8a8f96', '#5a1a24', '#b8b4a8'];

export function makeCar(model = 'sedan', color = '#c0392b') {
  // До загрузки нового FBI-ассета используем обычный SUV; после появления GLB автоматически включится Humvee.
  const assetModel = A.cars[model] ? model : model === 'humvee' ? 'suv' : model;
  const m = createCarModel(assetModel, color);
  if (!m) throw new Error(`Не удалось создать транспорт: ${model} (ассет ${assetModel} не загружен)`);
  m.spec = CAR_MODELS[assetModel] || CAR_MODELS[model];
  m.assetModel = assetModel;
  return m;
}
