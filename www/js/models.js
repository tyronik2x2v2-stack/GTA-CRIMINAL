// Процедурные 3D-модели: люди и транспорт.
import * as THREE from '../lib/three.module.min.js';
import { nameTexture } from './textures.js';
import { gtaAnimate, holdProp } from './gtaanim.js';
import { A, createCharacter, createCarModel, aimBone, fleetHas } from './assets.js';
import { FLEET } from './fleet.js';
import { RESIDENTS } from './population.js';
import { GUN_MODELS } from './gunmodels.js';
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
  { id: 17, name: 'Агент ФБР', gender: 'm', model: 'fbi', hidden: true, faction: 'fbi', fallback: { model: 'man', look: { top: '#14182a', bottom: '#14161c', shoes: '#0a0a0a', skin: 1 } } },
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
  // Новые комплекты 3.6.6: отдельные сочетания цветов верхней одежды, брюк и обуви.
  { id: 39, name: 'Тактический город', gender: 'm', model: 'man', price: 4200, look: { top: '#37483c', bottom: '#2b3238', shoes: '#15181b', skin: 2 } },
  { id: 40, name: 'Красный Street', gender: 'm', model: 'man', price: 3600, look: { top: '#8a2435', bottom: '#20232a', shoes: '#101114', skin: 1 } },
  { id: 41, name: 'Городской бизнес', gender: 'm', model: 'man', price: 5800, look: { top: '#263b57', bottom: '#4a515c', shoes: '#24262a', skin: 0 } },
  { id: 42, name: 'Серый минимализм', gender: 'm', model: 'man', price: 3000, look: { top: '#969da5', bottom: '#323a45', shoes: '#191d22', skin: 3 } },
  { id: 43, name: 'Изумрудный спорт', gender: 'm', model: 'man', price: 3900, look: { top: '#1b7256', bottom: '#1e2c2d', shoes: '#e0e0d8', skin: 2 } },
  { id: 44, name: 'Бордовый шик', gender: 'f', model: 'woman', price: 4700, look: { top: '#823c5e' } },
  { id: 45, name: 'Синяя ночь', gender: 'f', model: 'woman', price: 4000, look: { top: '#42699a' } },
];
export const skinBy = (faction) => SKINS.find((s) => s.faction === faction);

// Реалистичная палитра для NPC
const NPC_TOPS = ['#2b3242', '#5a5a5e', '#7a2a2a', '#3a4a3a', '#c8b89a', '#ffffff', '#4a5a7a', '#8a6a4a', '#1f1f22', '#6a3a4a'];
const NPC_BOTTOMS = ['#2a3448', '#3a3a3e', '#5a4a3a', '#6a7280', '#202024', '#4a4a3a'];

// жители GTA — тоже скины: номер 1000 + номер модели в GTA
const residents = new Map(Object.entries(RESIDENTS).map(([n, [id, gender, anim]]) => [1000 + id, { id: 1000 + id, name: n.toUpperCase(), gender, model: 'p_' + n, resident: n, hidden: true, anim, fallback: { model: gender === 'f' ? 'woman' : 'man', look: {} } }]));
export const residentSkin = (id) => residents.get(Number(id)) || null;
const GAIT = { gang1: 'walk_gang1', gang2: 'walk_gang2', oldman: 'walk_old', oldfatman: 'walk_old', oldwoman: 'walk_old', oldfatwoman: 'walk_old' };

// какая модель нужна скину, если она ещё не прочитана: тогда на персонаже пока замена (null — всё на месте)
export function missingModel(skinId) {
  if (residentSkin(skinId)) return null;
  const n = Number(skinId), s = SKINS[Number.isFinite(n) ? ((Math.trunc(n) % SKINS.length) + SKINS.length) % SKINS.length : 0];
  return s && !A.chars[s.model] ? s.model : null;
}
export function makeHuman(skinId = 0, overrides = {}) {
  const rawSkin = Number(skinId);
  const normalizedSkin = Number.isFinite(rawSkin) ? ((Math.trunc(rawSkin) % SKINS.length) + SKINS.length) % SKINS.length : 0;
  const s = residentSkin(rawSkin) || SKINS[normalizedSkin] || SKINS[0];
  let model = s.model;
  let look = s.look ? { ...s.look } : null;
  if (!A.chars[model] && s.fallback) { model = s.fallback.model; look = { ...s.fallback.look }; }
  // Случайные прохожие используют готовые детализированные варианты одежды, а не только цветовые множители базовой модели.
  if (overrides.random && (model === 'man' || model === 'woman')) {
    const maleLooks = ['civ_street', 'civ_biz', 'civ_track', 'civ_plaid', 'civ_leather', 'civ_flannel',
      'civ_bomber', 'civ_trackjkt', 'civ_denim', 'civ_polo', 'civ_summer', 'civ_dandy',
      'civ_brownleather', 'civ_hoodie', 'civ_suit', 'civ_sport', 'civ_worker'];
    const femaleLooks = ['w_student', 'w_business', 'w_fashion', 'w_surfer', 'w_homeless'];
    const variants = (model === 'man' ? maleLooks : femaleLooks).filter((name) => A.chars[name]);
    if (variants.length) {
      model = variants[randi(0, variants.length - 1)];
      look = null;
    }
  }
  if (overrides.random && model === 'man') {
    look = { top: NPC_TOPS[randi(0, NPC_TOPS.length - 1)], bottom: NPC_BOTTOMS[randi(0, NPC_BOTTOMS.length - 1)], skin: randi(0, 3) };
  } else if (overrides.random && model === 'woman') {
    look = { top: NPC_TOPS[randi(0, NPC_TOPS.length - 1)] };
  }
  const ch = createCharacter(model, look);
  ch.skin = s;
  ch.prop = null;
  ch.setProp = (name) => setHandProp(ch, name);
  ch.state = '';
  ch.gait = /gang|street|track|hoodie/.test(model) ? (Math.random() < 0.5 ? 'walk_gang1' : 'walk_gang2') : Math.random() < 0.12 ? 'walk_old' : 'walk_civi';
  if (s.resident) ch.gait = GAIT[s.anim] || 'walk_civi';
  ch.group.traverse((o) => { if (o.isMesh && /Teeth|Beard/.test(o.name)) o.visible = false; });
  if (model === 'bomzh') dressBum(ch);
  return ch;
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
const WEAPON_PROPS = {
  ...GUN_MODELS,
  bat: () => {
    const g = new THREE.Group();
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.016, 0.85, 8), mat('#b8874d', { roughness: 0.6 }));
    m.position.y = 0.3; g.add(m);
    return g;
  },
};
// Модели GTA SA: оружие игры → модель; без закрытых файлов остаются прежние
const GTA_GUNS = { pistol: 'colt45', silenced: 'silenced', deagle: 'desert_eagle', shotgun: 'chromegun', spas: 'shotgspa', sawnoff: 'sawnoff', smg: 'mp5lng', uzi: 'micro_uzi', tec9: 'tec9', rifle: 'ak47', m4: 'm4', sniper: 'sniper', rpg: 'rocketla', grenade: 'grenade', molotov: 'molotov', bat: 'bat', baton: 'nitestick', knife: 'knifecur', katana: 'katana', spray: 'spraycan' };
export const isGtaGun = (n) => !!A.guns?.getObjectByName(GTA_GUNS[n] || '');
function gtaGun(n) {
  const src = GTA_GUNS[n] && A.guns?.getObjectByName(GTA_GUNS[n]); if (!src) return null;
  const g = new THREE.Group(), o = src.clone(true); o.traverse((m) => { if (m.isMesh) m.castShadow = true; }); g.add(o); return g;
}
function makeProp(name, skin) {
  const own = gtaGun(skin || name); if (own) return own;
  // Для перечисленных видов оружия приоритет у новых процедурных моделей, а не у старых handprops.glb.
  const src = GUN_MODELS[name] ? null : A.city.handprops?.scene.getObjectByName(name);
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
    } else if (WEAPON_PROPS[name]) {
      PROP_CACHE[name] = WEAPON_PROPS[name]();
    } else if (name === 'bottle') {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.26, 10), new THREE.MeshStandardMaterial({ color: '#3a6a2a', roughness: 0.1, transparent: true, opacity: 0.8 }));
      m.position.y = 0.1; const g = new THREE.Group(); g.add(m); PROP_CACHE[name] = g;
    } else return null;
  }
  return PROP_CACHE[name].clone(true);
}

// модель предмета отдельно от руки: летящая граната, витрина
export const weaponModel = (n) => makeProp(n, n) || new THREE.Group();
function setHandProp(h, name) {
  const skin = name && h.gunSkin?.[0] === name ? h.gunSkin[1] : null;
  if (h.propName === name && (h.propSkin || null) === skin) return;
  h.propSkin = skin;
  if (h.prop) { h.group.remove(h.prop); h.prop = null; }
  h.propName = name || null;
  if (!name) return;
  const o = makeProp(name, skin);
  if (!o) return;
  h.prop = o;
  h.group.add(o);
}

const _fwd = new THREE.Vector3(), _d = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _side = new THREE.Vector3();
const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3();

// Направить руку: плечо → направление d1, предплечье → d2 (s: 1 = левая, -1 = правая)
function arm(b, L, d1, d2, weight = 1) {
  aimBone(L ? b.LeftArm : b.RightArm, L ? b.LeftForeArm : b.RightForeArm, d1, weight);
  aimBone(L ? b.LeftForeArm : b.RightForeArm, L ? b.LeftHand : b.RightHand, d2, weight);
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
const _t1 = new THREE.Quaternion(), _t2 = new THREE.Quaternion(), _t3 = new THREE.Quaternion();
function tiltBone(bone, angle) { // вверх — положительный угол
  bone.updateWorldMatrix(true, false);
  bone.getWorldQuaternion(_t1); bone.parent.getWorldQuaternion(_t2);
  bone.quaternion.copy(_t2.invert().multiply(_t3.setFromAxisAngle(_side, -angle)).multiply(_t1));
  bone.updateWorldMatrix(false, true);
}

// Анимация: клипы idle/walk/run + процедурные позы поверх
export function animateHuman(h, dt, t, speed, state = 'walk') {
  // Keep footfalls stable when input fluctuates around the walk/run threshold.
  h.gaitSpeed = (h.gaitSpeed ?? speed) + (speed - (h.gaitSpeed ?? speed)) * (1 - Math.exp(-14 * dt));
  speed = h.gaitSpeed;
  const wasMoving = h.walking, moving = speed > (wasMoving ? 0.12 : 0.24);
  // движения из GTA San Andreas; если их нет в сборке — прежние клипы и позы
  const gta = gtaAnimate(h, dt, t, speed, state);
  if (!gta) {
  h.walking = moving;
  h.running = speed > (h.running ? 3.65 : 4.15);
  const still = state === 'sit' || state === 'ride' || state === 'lie' || state === 'enterCar' || state === 'exitCar' || state === 'cuffed' && !moving || state === 'beg' || state === 'handsup' || state === 'tired';
  if (still) h.play('idle', 0.3, state === 'lie' ? 0.2 : 0.6);
  else if (!moving) h.play('idle', 0.3, 1);
  else if (h.running && state !== 'carry' && state !== 'cuffed') h.play('run', 0.25, clamp(speed / 6, 0.7, 1.3));
  else h.play('walk', 0.25, clamp(speed / 1.7, 0.6, 1.5));
  h.mixer.update(dt);
  }
  if (h.recoil) h.recoil = Math.max(0, h.recoil - dt * 5);
  if (h.pump) h.pump = Math.max(0, h.pump - dt * 1.4);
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
  const wantProp = state === 'ride' || state === 'drive' || h.clip ? null : state === 'beg' ? (h.neckSign ? null : 'sign') : state === 'baton' ? 'baton' : state === 'phone' ? 'phone' : state === 'aim' ? (h.weapon || 'pistol') : state === 'watch' ? null : h.userProp || null;
  setHandProp(h, wantProp); // сам выходит, если предмет и модель те же
  if (gta?.done) {
    // наклон корпуса вслед за прицелом по высоте
    if (state === 'aim' && h.aimPitch && (h.reloadP ?? -1) < 0) tiltBone(b.Spine1 || b.Spine, h.aimPitch);
  } else switch (state) {
    case 'carry':
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0.8, -0.55, s * 0.15), V(_b, 1, 0.15, -s * 0.45));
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
      // Устойчивая стойка при стрельбе на месте: короткий шаг и мягко согнутые колени.
      if (!moving) {
        h.root.position.y = -0.05;
        for (const s of [1, -1]) {
          const L = s > 0;
          aimBone(L ? b.LeftUpLeg : b.RightUpLeg, L ? b.LeftLeg : b.RightLeg, V(_a, L ? 0.32 : -0.08, -1, s * 0.16), 0.9);
          aimBone(L ? b.LeftLeg : b.RightLeg, L ? b.LeftFoot : b.RightFoot, V(_b, L ? -0.02 : -0.28, -1, s * 0.08), 0.9);
        }
      }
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
        // Помповое движение цевья дробовика после выстрела.
        const pump = h.propName === 'shotgun' && h.pump > 0 ? Math.sin(clamp(1 - h.pump, 0, 1) * Math.PI) : 0;
        arm(b, true, V(_a, 0.9 - pump * 0.55, -0.15 + kick * 0.2 - pump * 0.2, -0.05), V(_b, 1, 0.08 + kick * 0.45, -0.38 - pump * 0.2));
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
    case 'enterCar':
    case 'exitCar': {
      // Поэтапная посадка: дотянуться до двери, наклониться в салон, перенести ноги и сесть.
      const p = clamp(h.actionP ?? 0, 0, 1);
      const ease = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
      const enter = state === 'enterCar';
      const phase = enter ? p : 1 - p;
      const reach = ease(phase / 0.24);
      const handle = reach * (1 - ease((phase - 0.2) / 0.18));
      const lean = ease((phase - 0.16) / 0.56);
      const settle = ease((phase - 0.66) / 0.34);
      aimBone(b.Spine || b.Hips, b.Spine1 || b.Spine2, V(_a, 0.2 + 0.78 * lean, 1, 0), 0.92 * reach);
      aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.42 + 0.52 * lean, 1, 0), 0.92 * reach);
      aimBone(b.Neck, b.Head, V(_a, 0.2 + 0.15 * handle, 1, 0), 0.65 * reach);
      // Сначала рука ищет ручку, затем обе руки переходят в положение опоры на салон.
      arm(b, false, V(_a, 0.3 + 0.5 * handle + 0.25 * lean, -0.48, -0.3), V(_b, 0.78 + 0.12 * lean, 0.35, -0.12), reach);
      arm(b, true, V(_a, 0.22 + 0.3 * handle + 0.5 * lean, -0.62, 0.3), V(_b, 0.86, 0.28, 0.12), reach);
      for (const s of [1, -1]) {
        const L = s > 0;
        const step = ease((phase - (L ? 0.24 : 0.49)) / 0.42);
        aimBone(L ? b.LeftUpLeg : b.RightUpLeg, L ? b.LeftLeg : b.RightLeg, V(_a, 0.78 * step + 0.18 * settle, -1 + 0.77 * step, s * 0.08), 0.87 * reach);
        aimBone(L ? b.LeftLeg : b.RightLeg, L ? b.LeftFoot : b.RightFoot, V(_b, 0, -1, 0), 0.76 * reach);
      }
      h.root.position.y = -0.11 * lean - 0.19 * settle + 0.015 * handle;
      h.root.position.z = 0.15 * lean + 0.24 * settle;
      break;
    }
    case 'lie':
      // лежит на спине
      h.root.rotation.x = -Math.PI / 2;
      h.root.position.y = 0.12;
      h.root.position.z = -0.9;
      for (const s of [1, -1]) arm(b, s > 0, V(_a, 0, -0.3, s * 1), V(_b, 0.3, -0.3, s * 1));
      break;
  }
  // Keep procedural motion on top of the retargeted locomotion clips.
  const groundState = state === 'walk' || state === '' || state === 'carry';
  const yaw = h.group.rotation.y;
  const delta = yaw - (h.previousYaw ?? yaw);
  h.previousYaw = yaw;
  const turn = clamp(Math.atan2(Math.sin(delta), Math.cos(delta)) / Math.max(dt, 0.001), -5, 5);
  h.turn = (h.turn || 0) + (turn - (h.turn || 0)) * (1 - Math.exp(-10 * dt));
  if (groundState && !gta?.done) {
    const lift = clamp((h.verticalSpeed ?? 0) / 5.5, -1, 1);
    const air = h.air ? clamp((h.jumpHeight ?? 1) / 0.32, 0, 1) : 0;
    const land = h.landing > 0 ? Math.sin(Math.PI * clamp(h.landing / 0.25, 0, 1)) : 0;
    const sprint = clamp((speed - 3.5) / 3, 0, 1);
    if (air > 0 || land > 0) {
      const tuck = air * (1 - Math.abs(lift) * 0.55);
      h.root.position.y = -0.105 * land;
      aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.4, 1, 0), 0.65 * land + 0.32 * tuck);
      for (const s of [1, -1]) {
        const L = s > 0;
        const bend = tuck * (L ? 0.92 : 0.53) + 0.54 * land;
        const weight = Math.min(1, air + land);
        aimBone(L ? b.LeftUpLeg : b.RightUpLeg, L ? b.LeftLeg : b.RightLeg,
          V(_a, bend, -1 + tuck * 0.42, s * 0.08), weight);
        aimBone(L ? b.LeftLeg : b.RightLeg, L ? b.LeftFoot : b.RightFoot,
          V(_b, -0.48 * (tuck + land), -1, 0), weight);
        if (state !== 'carry') arm(b, L, V(_a, 0.14 - s * lift * 0.4, -0.52, s * (0.45 + tuck * 0.5)),
          V(_b, 0.62, lift * 0.55, s * 0.32), weight);
      }
    } else {
      const glance = h.turn * 0.075;
      if (moving) {
        if (sprint > 0) aimBone(b.Spine1 || b.Spine, b.Spine2 || b.Neck, V(_a, 0.28 * sprint, 1, 0), 0.62);
        if (sprint > 0 || Math.abs(glance) > 0.015) aimBone(b.Neck, b.Head, V(_a, 0.06, 1, glance), 0.5);
      } else if (state !== 'carry') {
        // Offset idle cycles so a crowd does not breathe in unison.
        const phase = t * 2.45 + h.group.id * 1.73;
        h.root.position.y = Math.sin(phase) * 0.005;
        h.root.rotation.y += 0.025 * Math.sin(phase * 0.48);
      }
    }
  }
  // смена оружия: рука идёт от кобуры/спины вверх
  if (h.drawT > 0) {
    h.drawT = Math.max(0, h.drawT - dt);
    h.group.updateWorldMatrix(false, true);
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
    if (gta?.done && WEAPON_PROPS[h.propName] || gta?.done && (h.propName === 'baton' || h.propName === 'taser')) { holdProp(h, hand); return; }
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
  humvee:  { name: 'FBI Humvee', price: 0, maxSpeed: 34, accel: 10, kind: 'car', len: 4.8, wid: 2.4, h: 1.9, seats: 4, tank: 90, police: true },
  moto:    { name: 'Мотоцикл «Стриж»', price: 24000, maxSpeed: 40, accel: 14, kind: 'bike', len: 2.1, wid: 0.75, h: 1.15, seats: 1, tank: 18 },
  pickup:  { name: 'Пикап «Ранчо»', price: 42000, maxSpeed: 31, accel: 9.5, kind: 'car', len: 5.3, wid: 2.05, h: 1.85, seats: 4, tank: 80 },
  lux:     { name: 'Седан «Премьер»', price: 150000, maxSpeed: 40, accel: 12, kind: 'car', len: 5.2, wid: 1.95, h: 1.5, seats: 4, tank: 75 },
  m5f90:   { name: 'BMW M5 F90 Competition', price: 320000, maxSpeed: 85, accel: 15.5, kind: 'car', len: 4.99, wid: 1.93, h: 1.48, seats: 5, tank: 68 },
};

export const CAR_COLORS = ['#9e1b1b', '#1d4f91', '#2f5d3a', '#d4a017', '#e8e8e8', '#1c2530', '#4a2a5a', '#c25a12', '#7d8288', '#0d0d0f', '#1b6b66', '#8a8f96', '#5a1a24', '#b8b4a8'];

// Парк GTA San Andreas: характеристики из handling.cfg и carcols.dat (fleet.js)
const KIND = { car: 'car', mtruck: 'car', bike: 'bike', bmx: 'bike', quad: 'bike', boat: 'boat', heli: 'heli', plane: 'plane', train: 'train', trailer: 'trailer' };
for (const [m, r] of Object.entries(FLEET)) {
  const [id, name, type, section, len, wid, h, mass, max, power, grip, brake, lock, dmg, price, seats, drive, idle, horn, pitch, colors] = r;
  if (CAR_MODELS[m]) continue;
  const kind = KIND[type], air = kind === 'heli' || kind === 'plane';
  CAR_MODELS[m] = {
    fleet: true, id, name, type, kind, section, price: kind === 'trailer' || kind === 'train' ? 0 : price, colors, len: air ? Math.min(len, kind === 'heli' ? len * 0.75 : len) : len, wid: air ? Math.min(wid, len * 0.3) : kind === 'car' ? Math.min(wid, 3.6) : wid, h: Math.min(h, 6),
    span: wid, mass, maxSpeed: max, accel: type === 'bmx' ? 5 : Math.max(4, power * (kind === 'bike' ? 0.6 : 0.46)), grip: grip / 0.7, brake: 14 + brake * 1.6, turn: Math.max(0.7, Math.min(1.25, lock / 32)), dmg,
    seats: kind === 'bike' ? 1 : seats, tank: type === 'bmx' ? 1 : kind === 'bike' ? 18 : air ? 220 : kind === 'boat' ? 120 : mass > 3500 ? 140 : Math.round(45 + mass / 70),
    snd: [drive, idle], horn: [horn, pitch], police: /^(copcar|copbike|fbi|enforcer|swat|polmav|predator|barracks|rhino)/.test(m), taxi: m === 'cabbie', noFuel: type === 'bmx' || kind === 'train',
  };
}
// у машин с прежними именами звук — от оригинальной модели
for (const [m, src] of Object.entries({ scooter: 'faggio', moto: 'pcj600', hatch: 'blistac', sedan: 'premier', suv: 'landstal', sport: 'infernus', muscle: 'buffalo', taxi: 'taxi', van: 'burrito', police: 'copcarla', pickup: 'bobcat', lux: 'washing', m5f90: 'sultan', humvee: 'patriot' })) {
  const r = FLEET[src]; if (r) Object.assign(CAR_MODELS[m], { snd: [r[16], r[17]], horn: [r[18], r[19]], src });
}

// пустая заготовка, пока модель читается: место машины занято, но её не видно
function blankCar(spec) {
  const group = new THREE.Group(), body = new THREE.Group(), root = new THREE.Group(); body.add(root); group.add(body);
  return { group, body, root, wheels: [], front: [], sirenMats: [], rotors: [], paint: new THREE.MeshStandardMaterial(), rollingRadius: 0.35, seat: null, back: null, engine: null, cap: null, blank: true, spec };
}

export function makeCar(model = 'sedan', color = '#c0392b') {
  const spec = CAR_MODELS[model];
  if (!spec) throw new Error('Неизвестная модель транспорта: ' + model);
  if (!A.cars[model] && fleetHas(model)) return blankCar(spec);
  const assetModel = A.cars[model] ? model : A.cars.sedan ? 'sedan' : Object.keys(A.cars)[0];
  if (!assetModel) throw new Error('Не загружены 3D-модели автомобилей');
  const m = createCarModel(assetModel, color);
  if (!m || !m.group) throw new Error('Не удалось создать 3D-модель транспорта: ' + assetModel);
  m.spec = spec;
  m.assetFallback = assetModel !== model;
  return m;
}
