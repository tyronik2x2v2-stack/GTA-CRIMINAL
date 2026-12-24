// Люди, оружие и транспорт: модели и движения GTA San Andreas (assets/gta). Других моделей у игры нет.
import * as THREE from '../lib/three.module.min.js';
import { nameTexture } from './textures.js';
import { gtaAnimate, holdProp } from './gtaanim.js';
import { A, createCharacter, createCarModel, aimBone, fleetHas } from './assets.js';
import { carKey } from './gtafiles.js';
import { FLEET } from './fleet.js';
import { OWN } from './owncars.js';
import { RESIDENTS } from './population.js';
import { clamp } from './state.js';

const matCache = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.75, ...opts }));
  return matCache.get(key);
}


// ---------- Скины персонажей ----------
// [название, житель GTA, цена, дополнительно]; номер скина — место в списке: он хранится у игроков, порядок не менять
export const SKINS = [
  ['Бомж', 'wmotr1', 0, { start: true }],
  ['Уличный', 'hmyst', 800],
  ['Деловой', 'wmybu', 5000],
  ['Спортсмен', 'wmyjg', 1500],
  ['Работяга', 'wmymech', 600],
  ['Студентка', 'wfyst', 1200],
  ['Бизнесвумен', 'wfybu', 5000],
  ['Модница', 'wfyri', 3000],
  ['Байкер', 'bikera', 2500],
  ['Пляжница', 'wfybe', 1500],
  ['Спецназ', 'swat', 0, { faction: 'swat' }],
  ['Полицейский', 'lapd1', 0, { faction: 'police' }],
  ['Банда «Северные»', 'fam1', 0, { faction: 'gang_north' }],
  ['Банда «Южные»', 'ballas1', 0, { faction: 'gang_south' }],
  ['Медик', 'laemt1', 0, { faction: 'medic' }],
  ['Горожанин', 'wmyst', 400],
  ['Бездомная', 'swfost', 0, { start: true }],
  // организации
  ['Агент ФБР', 'fbi', 0, { faction: 'fbi' }],
  ['Военный', 'army', 0, { faction: 'army' }],
  ['Мафиози', 'maffa', 0, { faction: 'mafia' }],
  ['Репортёр', 'wmyri', 0, { faction: 'news' }],
  ['Сотрудник правительства', 'bmybu', 0, { faction: 'gov' }],
  ['Банда «Восточные»', 'lsv1', 0, { faction: 'gang_east' }],
  ['Пожарный', 'lafd1', 0, { faction: 'fire' }],
  // гражданская одежда (магазин)
  ['Молодёжный', 'bmyst', 1800],
  ['Офисный стиль', 'somybu', 7000],
  ['Велосипедист', 'wmymoun', 2200],
  ['Строитель', 'wmycon', 900],
  ['Стиляга', 'bmyri', 4000],
  ['Пляжный', 'hmybe', 1000],
  ['Бунтарь', 'wmycr', 3500],
  ['Гламур', 'sofyri', 8000],
  ['Спортсменка', 'wfyjg', 2000],
  ['Вечерний образ', 'hfyri', 2500],
  ['Кэжуал', 'hfyst', 900],
  ['Турист', 'wmybp', 2800],
  ['BMX', 'wmybmx', 1900],
  ['Хиппи', 'swmyhp1', 2400],
  ['Гольфист', 'wmygol1', 1300],
  ['Диджей', 'bmydj', 4200],
  ['Сан-Фиерро', 'swmyst', 3600],
  ['Городской бизнес', 'somyri', 5800],
  ['Фермер', 'cwmyfr', 3000],
  ['Азиатский стиль', 'omyst', 3900],
  ['Звезда клуба', 'bfyri', 4700],
  ['Деловая леди', 'sofybu', 4000],
  // эксклюзивы доната (server/goods.js): в магазине одежды их нет
  ['Дон', 'mafboss', 0, { vc: true }],
  ['Глава Триады', 'triboss', 0, { vc: true }],
  ['Король рок-н-ролла', 'vimyelv', 0, { vc: true }],
  ['Хозяин улиц', 'bmypimp', 0, { vc: true }],
  ['Боксёр', 'vbmybox', 0, { vc: true }],
  ['Святой отец', 'wmych', 0, { vc: true }],
  ['Крупье', 'vwfycrp', 0, { vc: true }],
  ['Леди-механик', 'mecgrl3', 0, { vc: true }],
  ['Роллерша', 'wfyro', 0, { vc: true }],
  ['Мастер карате', 'omykara', 0, { vc: true }],
].map(([name, ped, price, more], id) => ({ id, name, gender: RESIDENTS[ped][1], model: 'p_' + ped, anim: RESIDENTS[ped][2], price, hidden: !!(more?.faction || more?.vc), ...more }));
export const skinBy = (faction) => SKINS.find((s) => s.faction === faction);

// жители GTA — тоже скины: номер 1000 + номер модели в GTA
const residents = new Map(Object.entries(RESIDENTS).map(([n, [id, gender, anim]]) => [1000 + id, { id: 1000 + id, name: n.toUpperCase(), gender, model: 'p_' + n, hidden: true, anim }]));
export const residentSkin = (id) => residents.get(Number(id)) || null;
const GAIT = { gang1: 'walk_gang1', gang2: 'walk_gang2', oldman: 'walk_old', oldfatman: 'walk_old', oldwoman: 'walk_old', oldfatwoman: 'walk_old' };
const skinInfo = (id) => { const n = Math.trunc(Number(id)); return residentSkin(n) || SKINS[Number.isFinite(n) ? ((n % SKINS.length) + SKINS.length) % SKINS.length : 0]; };

// какая модель нужна скину, если она ещё не прочитана (null — уже в памяти)
export function missingModel(skinId) { const m = skinInfo(skinId).model; return A.chars[m] ? null : m; }
// пока модель читается, на её месте обычный горожанин
export function makeHuman(skinId = 0) {
  const s = skinInfo(skinId), ch = createCharacter(A.chars[s.model] ? s.model : s.gender === 'f' ? 'p_wfyst' : 'p_wmyst');
  ch.skin = s;
  ch.prop = null;
  ch.setProp = (name) => setHandProp(ch, name);
  ch.gait = GAIT[s.anim] || 'walk_civi';
  return ch;
}


// ---------- Предметы в руках ----------
// Оружие игры → модель GTA SA; ствол смотрит вперёд (+Z), начало координат — у рукояти. Электрошокера в GTA нет: вместо него пистолет с глушителем
const GTA_GUNS = { pistol: 'colt45', taser: 'silenced', silenced: 'silenced', deagle: 'desert_eagle', shotgun: 'chromegun', spas: 'shotgspa', sawnoff: 'sawnoff', smg: 'mp5lng', uzi: 'micro_uzi', tec9: 'tec9', rifle: 'ak47', m4: 'm4', sniper: 'sniper', rpg: 'rocketla', grenade: 'grenade', molotov: 'molotov', bat: 'bat', baton: 'nitestick', knife: 'knifecur', katana: 'katana', spray: 'spraycan' };
const isGun = (n) => n in GTA_GUNS;
// телефон, бутылка и табличка — из набора вещей игры (assets/city/handprops.glb)
function makeProp(name, skin) {
  const src = GTA_GUNS[skin] && A.guns?.getObjectByName(GTA_GUNS[skin]) || (isGun(name) ? A.guns?.getObjectByName(GTA_GUNS[name]) : A.city.handprops?.scene.getObjectByName(name));
  if (!src) return null;
  const o = src.clone(true); o.traverse((m) => { if (m.isMesh) m.castShadow = true; });
  if (!isGun(name)) { o.position.set(0, 0, 0); return o; }
  const g = new THREE.Group(); g.add(o); return g;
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

const _fwd = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _side = new THREE.Vector3();
const _p1 = new THREE.Vector3(), _p2 = new THREE.Vector3();

// Направить руку: плечо → направление d1, предплечье → d2 (s: 1 = левая, -1 = правая)
function arm(b, L, d1, d2, weight = 1) {
  aimBone(L ? b.LeftArm : b.RightArm, L ? b.LeftForeArm : b.RightForeArm, d1, weight);
  aimBone(L ? b.LeftForeArm : b.RightForeArm, L ? b.LeftHand : b.RightHand, d2, weight);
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

// Движения GTA San Andreas (gtaanim.js); поверх — позы, которых в GTA нет: табличка, кирка, приветствие, наручники, часы
export function animateHuman(h, dt, t, speed, state = 'walk') {
  // Keep footfalls stable when input fluctuates around the walk/run threshold.
  h.gaitSpeed = (h.gaitSpeed ?? speed) + (speed - (h.gaitSpeed ?? speed)) * (1 - Math.exp(-14 * dt));
  speed = h.gaitSpeed;
  const gta = gtaAnimate(h, dt, t, speed, state);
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
  const wantProp = state === 'ride' || state === 'drive' || h.clip ? null : state === 'beg' ? 'sign' : state === 'baton' ? 'baton' : state === 'phone' ? 'phone' : state === 'aim' ? (h.weapon || 'pistol') : state === 'watch' ? null : h.userProp || null;
  setHandProp(h, wantProp); // сам выходит, если предмет и модель те же
  if (gta?.done) {
    // наклон корпуса вслед за прицелом по высоте
    if (state === 'aim' && h.aimPitch && (h.reloadP ?? -1) < 0) tiltBone(b.Spine1 || b.Spine, h.aimPitch);
  } else switch (state) {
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
    case 'cuffed':
      for (const s of [1, -1]) arm(b, s > 0, V(_a, -0.45, -1, s * 0.25), V(_b, -1, -0.1, -s * 0.7));
      break;
    case 'watch':
      // смотрит на наручные часы: левая рука перед грудью, голова опущена
      arm(b, true, V(_a, 0.5, -0.7, 0.2), V(_b, 0.45, 0.35, -0.85));
      aimBone(b.Neck, b.Head, V(_a, 0.8, -0.45, 0.15), 0.6);
      break;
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
    if (isGun(h.propName)) holdProp(h, hand);
    else if (h.propName === 'phone') h.prop.rotation.set(0, Math.PI / 2, 0);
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
  humvee:  { name: 'FBI Rancher', price: 0, maxSpeed: 34, accel: 10, kind: 'car', len: 4.8, wid: 2.4, h: 1.9, seats: 4, tank: 90, police: true },
  moto:    { name: 'Мотоцикл «Стриж»', price: 24000, maxSpeed: 40, accel: 14, kind: 'bike', len: 2.1, wid: 0.75, h: 1.15, seats: 1, tank: 18 },
  pickup:  { name: 'Пикап «Ранчо»', price: 42000, maxSpeed: 31, accel: 9.5, kind: 'car', len: 5.3, wid: 2.05, h: 1.85, seats: 4, tank: 80 },
  lux:     { name: 'Седан «Премьер»', price: 150000, maxSpeed: 40, accel: 12, kind: 'car', len: 5.2, wid: 1.95, h: 1.5, seats: 4, tank: 75 },
};

export const CAR_COLORS = ['#9e1b1b', '#1d4f91', '#2f5d3a', '#d4a017', '#e8e8e8', '#1c2530', '#4a2a5a', '#c25a12', '#7d8288', '#0d0d0f', '#1b6b66', '#8a8f96', '#5a1a24', '#b8b4a8'];

// Парк GTA San Andreas: характеристики из handling.cfg и carcols.dat (fleet.js)
const KIND = { car: 'car', mtruck: 'car', bike: 'bike', bmx: 'bike', quad: 'bike', boat: 'boat', heli: 'heli', plane: 'plane', train: 'train', trailer: 'trailer' };
for (const [m, r] of Object.entries(FLEET)) {
  const [id, name, type, section, len, wid, h, mass, max, power, grip, brake, lock, dmg, price, seats, drive, idle, horn, pitch, colors, turnMass, ride] = r;
  if (CAR_MODELS[m]) continue;
  const kind = KIND[type], air = kind === 'heli' || kind === 'plane';
  CAR_MODELS[m] = {
    fleet: true, id, name, type, kind, section, price: kind === 'trailer' || kind === 'train' ? 0 : price, colors, len: air ? Math.min(len, kind === 'heli' ? len * 0.75 : len) : len, wid: air ? Math.min(wid, len * 0.3) : kind === 'car' ? Math.min(wid, 3.6) : wid, h: Math.min(h, 6),
    span: wid, mass, turnMass, ride, maxSpeed: max, accel: type === 'bmx' ? 5 : Math.max(4, power * (kind === 'bike' ? 0.6 : 0.46)), grip: grip / 0.7, grip0: grip, lock, brake: 14 + brake * 1.6, turn: Math.max(0.7, Math.min(1.25, lock / 32)), dmg,
    seats: kind === 'bike' ? 1 : seats, tank: type === 'bmx' ? 1 : kind === 'bike' ? 18 : air ? 220 : kind === 'boat' ? 120 : mass > 3500 ? 140 : Math.round(45 + mass / 70),
    snd: [drive, idle], horn: [horn, pitch], police: /^(copcar|copbike|fbi|enforcer|swat|polmav|predator|barracks|rhino)/.test(m), taxi: m === 'cabbie', noFuel: type === 'bmx' || kind === 'train',
  };
}
// свои машины (owncars.js): звук и сигнал — от похожей машины GTA
for (const [m, r] of Object.entries(OWN)) { const l = FLEET[r.like]; CAR_MODELS[m] = { own: true, fleet: true, kind: 'car', type: 'car', turn: 1, grip: r.grip0 / 0.7, snd: [l[16], l[17]], horn: [l[18], l[19]], ...r }; }
// у машин с прежними именами звук — от оригинальной модели
for (const [m, src] of Object.entries({ scooter: 'faggio', moto: 'pcj600', hatch: 'blistac', sedan: 'premier', suv: 'landstal', sport: 'infernus', muscle: 'buffalo', taxi: 'taxi', van: 'burrito', police: 'copcarla', pickup: 'bobcat', lux: 'washing', humvee: carKey('humvee') })) {
  const r = FLEET[src]; if (r) Object.assign(CAR_MODELS[m], { snd: [r[16], r[17]], horn: [r[18], r[19]], src, mass: r[7], dmg: r[13], turnMass: r[21], ride: r[22], grip0: r[10], lock: r[12] }); // масса, момент, стойкость и подвеска — его же из handling.cfg
  if (r && carKey(m) !== m) Object.assign(CAR_MODELS[m], { len: r[4], wid: Math.min(r[5], 2.4), h: r[6] }); // модель из общего парка
}

// пустая заготовка, пока модель читается: место машины занято, но её не видно
function blankCar(spec) {
  const group = new THREE.Group(), body = new THREE.Group(), root = new THREE.Group(); body.add(root); group.add(body);
  return { group, body, root, wheels: [], front: [], sirenMats: [], rotors: [], paint: new THREE.MeshStandardMaterial(), rollingRadius: 0.35, seat: null, back: null, engine: null, cap: null, blank: true, spec };
}

export function makeCar(model = 'sedan', color = '#c0392b') {
  const spec = CAR_MODELS[model];
  if (!spec) throw new Error('Неизвестная модель транспорта: ' + model);
  if (!A.cars[carKey(model)] && fleetHas(model)) return blankCar(spec);
  const assetModel = A.cars[carKey(model)] ? model : 'sedan', m = createCarModel(assetModel, color);
  if (!m) throw new Error('Не удалось создать 3D-модель транспорта: ' + assetModel);
  m.spec = spec;
  return m;
}
