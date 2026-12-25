// Высокооплачиваемые работы: автоугонщик, дальнобойщик и охранник инкассатора.
// Прежние работы (грузчик, шахтёр, мусорщик…) платят сотнями, эти — тысянями: они длиннее, опаснее и требуют машины.
// Места устройства не вписаны в карту руками: они ставятся рядом с тем, что уже есть (тюнинг — там принимают угнанное,
// автосалон и заправка — там автобаза, банк — там инкассация), поэтому работают и во встроенном городе, и на карте GTA SA.
import { G, rand, randi, pick, fmtMoney } from './state.js';
import { Ped, Vehicle } from './entities.js';
import { CAR_MODELS } from './models.js';
import { fleetHas, loadFleet } from './assets.js';
import { civilSkins } from './ai.js';
import { chat } from './chat.js';
import { notify, confirmBox, dialog } from './ui.js';
import * as THREE from '../lib/three.module.min.js';
import { sfx } from './audio.js';

export const EXTRA = ['thief', 'truck', 'guard'];
export const isExtra = (t) => EXTRA.includes(t);

export const EXTRA_NAME = { thief: 'Автоугонщик', truck: 'Дальнобойщик', guard: 'Охранник инкассатора' };
export const EXTRA_DESC = {
  thief: 'Угоняйте машины и пригоняйте их в гараж. Работа опасная: после угона на вас объявят розыск.\nОплата: $3 000–20 000 за машину. Платят долю от стоимости машины, поэтому дорогая машина приносит в разы больше дешёвой.\nПремии: +20 % если машина цела, +15 % если уложились быстро, и до +50 % за серию угнанных подряд.\nНужен 3 уровень.',
  truck: 'Берите груз на автобазе и везите его в другой город: сначала выберите машину, потом подберётся груз.\nОплата: $2 000 за рейс плюс $2,2 за метр; развозная — ×0,85, фура — ×1, тягач с прицепом — ×1,35.\nГрузы разные: электроника дороже, но боится ударов; стройматериалы дешевле, но им всё нипочём. Премии: +20 % если груз цел, +15 % за быстрый рейс, +10 % за дальний.',
  guard: 'Сопровождайте инкассаторскую машину по точкам: банки и магазины. На одной из точек на вас могут напасть.\nОплата: $900–1 400 за точку и $2 500 за весь маршрут, плюс бонус, если машина цела.\nНужны права и 2 уровень.',
};
const LABEL = { thief: 'Угон', truck: 'Автобаза', guard: 'Инкассация' };

// ---------- места устройства ----------
export function addJobPlaces(W) {
  if (!W || !Array.isArray(W.pois) || W.pois.some((p) => p.type === 'thief')) return 0;
  const src = W.pois.slice(), made = [];
  const put = (type, base, name, dx, dz) => {
    const x = base.x + dx, z = base.z + dz, y = W.groundY?.(x, z) ?? base.y;
    // не ближе 12 м к другим местам (сама точка, рядом с которой ставим, не в счёт)
    if (src.some((q) => q !== base && Math.hypot(q.x - x, q.z - z) < 12) || made.some((q) => Math.hypot(q.x - x, q.z - z) < 12)) return null;
    const q = { type, name, x, y, z, color: type === 'thief' ? '#ff6b6b' : type === 'truck' ? '#4dabf7' : '#ffd24d', icon: type === 'thief' ? 'У' : type === 'truck' ? 'Г' : 'О' };
    made.push(q); W.pois.push(q); W.addHint?.(q);
    return q;
  };
  const of = (t) => src.filter((q) => q.type === t);
  // угон: там, где принимают машины (тюнинг), а где его нет — у автосалона и в порту
  for (const b of of('tuning')) put('thief', b, 'Угон · ' + (b.name || 'Гараж'), 15, -9);
  if (!made.some((q) => q.type === 'thief')) for (const b of [...of('dealer'), ...of('loader'), ...of('gas')].slice(0, 3)) put('thief', b, 'Угон · ' + (b.name || 'Гараж'), 15, -9);
  // автобаза: у автосалонов и грузового двора
  for (const b of [...of('dealer'), ...of('loader')].slice(0, 4)) put('truck', b, 'Автобаза · ' + (b.name || 'Депо'), -16, 10);
  if (!made.some((q) => q.type === 'truck')) for (const b of of('gas').slice(0, 2)) put('truck', b, 'Автобаза · ' + (b.name || 'Депо'), -16, 10);
  // инкассация: у банков
  for (const b of of('bank')) put('guard', b, 'Инкассация · ' + (b.name || 'Банк'), 13, 9);
  if (!made.some((q) => q.type === 'guard')) for (const b of of('cityhall').slice(0, 1)) put('guard', b, 'Инкассация · ' + (b.name || 'Мэрия'), 13, 9);
  return made.length;
}

// ---------- меню и начало смены ----------
export function extraMenu(gp, type) {
  const p = gp.p, name = EXTRA_NAME[type];
  if (G.job && G.job.type === type) {
    confirmBox(name, `Вы работаете: ${name}.\nЗаработано за смену: ${fmtMoney(G.job.earned)}\nЗакончить рабочий день?`, 'Уволиться', 'Продолжить').then((ok) => { if (ok) gp.quitJob(); });
    return;
  }
  if (G.job) { notify('Сначала закончите текущую работу (/quitjob)', 'err'); return; }
  if ((type === 'truck' || type === 'guard') && !p.licenses?.car) { notify('Нужны водительские права', 'err'); return; }
  if (p.level < (type === 'thief' ? 3 : 2)) { notify(`Работа доступна с ${type === 'thief' ? 3 : 2} уровня`, 'err'); return; }
  confirmBox(name, EXTRA_DESC[type], 'Начать работу', 'Отмена').then((ok) => {
    if (!ok) return;
    if (type !== 'truck') return startExtra(gp, type);
    // дальнобойщик сначала выбирает машину: зарплата зависит от грузовика, как в Arizona
    dialog({
      title: 'Выбор машины', text: 'Зарплата зависит от выбранного грузовика и груза.', items: [
        { label: 'Развозная — рейсы короче, оплата ×0,85', right: 'лёгкая' },
        { label: 'Фура — обычные дальние рейсы', right: 'стандарт' },
        { label: 'Тягач с прицепом — длинные маршруты, оплата ×1,35', right: 'тяжёлая' },
      ],
    }).then((r) => { if (r.ok) startExtra(gp, type, ['van', 'truck', 'rig'][r.index]); });
  });
}

const nearPoi = (type, x, z, not) => {
  const l = G.world.pois.filter((q) => q.type === type && q !== not && Number.isFinite(q.x));
  if (!l.length) return null;
  return l.map((q) => ({ q, d: Math.hypot(q.x - x, q.z - z) })).sort((a, b) => b.d - a.d)[0].q; // самая дальняя
};
// модель есть в игре: на карте GTA SA берутся модели парка GTA, во встроенном городе — свои
const known = (list) => list.filter((m) => CAR_MODELS[m]);
// мало того что модель есть в списке — её файл должен быть загружен, иначе машина выйдет невидимой
const hasAsset = (m) => !!CAR_MODELS[m] && fleetHas(m);
const BASE_CARS = ['sedan', 'sport', 'muscle', 'suv', 'hatch', 'lux'];
const carModels = () => { const l = G.world.gta ? known(['sentinel', 'bu llalo'.replace(' ', ''), 'previon', 'stallion', 'elegy', 'uranus', 'primo', 'tampa', 'mesa']).filter(hasAsset) : []; const b = known(BASE_CARS).filter(hasAsset); return l.length ? l : b.length ? b : ['sedan']; };
// Фура для дальнобойщика. Раньше здесь стоял фургон, и игрок всю дорогу ездил на «буханке» вместо грузовика.
// Теперь: на карте GTA SA — настоящие грузовики парка (самые длинные идут первыми), во встроенном городе — свой
// ГАЗ-66 «Шишига». Фургон остаётся самым последним запасным вариантом, если грузовика в игре нет вовсе.
const TRUCKS_SA = ['linerun', 'flatbed', 'yankee', 'dft30', 'mule'];
const GUARD_SA = ['burrito', 'boxville', 'pony', 'rumpo'];
// Классы машин дальнобойщика: зарплата зависит от грузовика и груза — как в Arizona.
const TRUCK_CLASS = {
  van: { name: 'Развозная', models: ['mule', 'pony', 'boxville'], mul: 0.85, trailer: false },
  truck: { name: 'Фура', models: ['linerun', 'yankee'], mul: 1, trailer: false },
  rig: { name: 'Тягач с прицепом', models: ['flatbed', 'linerun'], mul: 1.35, trailer: true },
};
const truckModel = (cls) => {
  const want = TRUCK_CLASS[cls] || TRUCK_CLASS.truck;
  if (G.world.gta) { for (const m of want.models) if (hasAsset(m)) return m; const l = TRUCKS_SA.filter(hasAsset); if (l.length) return l[0]; }
  if (hasAsset('gaz66')) return 'gaz66';
  const l = known(['gaz66', 'pickup', 'van']).filter(hasAsset);
  return l.length ? l[0] : 'van';
};
// Грузы: дороже платят за хрупкое, но оно сильнее бьётся. Целый груз даёт +20%.
const CARGO = [
  { name: 'Продукты', mul: 1, fragile: 0.6 },
  { name: 'Стройматериалы', mul: 0.9, fragile: 0.2 },
  { name: 'Топливо', mul: 1.15, fragile: 0.8 },
  { name: 'Электроника', mul: 1.3, fragile: 1.6 },
  { name: 'Новые машины', mul: 1.5, fragile: 1.1 },
];
const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
// Прицеп тягача: кузов на сцепке едет следом за машиной (визуальный, без своей физики)
function makeTrailer(v) {
  const g = new THREE.Group();
  const boxMat = new THREE.MeshStandardMaterial({ color: '#cfd4da', roughness: 0.6, metalness: 0.25 });
  const darkMat = new THREE.MeshStandardMaterial({ color: '#22252a', roughness: 0.9 });
  const box = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.6, 7), boxMat); box.position.y = 2.1; g.add(box);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.54, 0.5, 7.04), new THREE.MeshStandardMaterial({ color: '#c2255c', roughness: 0.5 })); stripe.position.y = 1.5; g.add(stripe);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.3, 7.6), darkMat); frame.position.set(0, 0.65, 0.3); g.add(frame);
  const wheelG = new THREE.CylinderGeometry(0.52, 0.52, 0.35, 14);
  for (const [x, z] of [[-1.15, 2.6], [1.15, 2.6], [-1.15, 1.5], [1.15, 1.5]]) {
    const w = new THREE.Mesh(wheelG, darkMat); w.rotation.z = Math.PI / 2; w.position.set(x, 0.52, z); g.add(w);
  }
  g.userData.ry = v.ry;
  G.scene.add(g);
  return g;
}
function trailerTick(gp, dt) {
  const j = G.job, v = j.vehicle, tr = j.trailer;
  if (!v || !tr) return;
  const fx = Math.sin(v.ry), fz = Math.cos(v.ry);
  const hx = v.x - fx * 4.8, hz = v.z - fz * 4.8; // точка сцепки позади кабины
  const want = Math.atan2(hx - tr.position.x, hz - tr.position.z);
  tr.userData.ry += angDiff(want, tr.userData.ry) * Math.min(1, dt * 2.5);
  const tx = Math.sin(tr.userData.ry), tz = Math.cos(tr.userData.ry);
  const cx = hx - tx * 3.6, cz = hz - tz * 3.6;
  tr.position.set(cx, G.world.groundY(cx, cz), cz);
  tr.rotation.y = tr.userData.ry;
}
const guardModel = () => {
  if (G.world.gta) { const l = GUARD_SA.filter(hasAsset); if (l.length) return l[0]; }
  const l = known(['gaz66', 'van']).filter(hasAsset);
  return l.length ? l[0] : 'van';
};

async function startExtra(gp, type, cls) {
  const w = G.world, pl = G.player;
  G.job = { type, name: EXTRA_NAME[type], step: 0, earned: 0, count: 0, target: null, extra: true };
  chat.sys(`Вы начали работу: ${EXTRA_NAME[type]}. Закончить: /quitjob или в месте устройства.`);
  if (type === 'thief') { thiefNext(gp); return; }
  // дальнобойщик и инкассатор работают на служебной машине: она ждёт на стоянке рядом
  const base = nearestPoi(type, pl.x, pl.z) || { x: pl.x, z: pl.z, y: pl.y };
  const s = gp.roadSpotNear(base.x, base.z) || { x: base.x + 4, z: base.z + 4, y: base.y };
  const model = type === 'truck' ? truckModel(cls) : guardModel();
  G.job.model = model;
  gp.jobText(type === 'truck' ? 'Готовим фуру…' : 'Готовим машину…');
  gp.setJobTarget(s.x, s.z);
  // модель грузовика могла ещё не подгрузиться — без этого машина вышла бы невидимой
  try { await loadFleet(model); } catch { /* не загрузилась — машина будет простой, но видимой */ }
  if (!G.job || G.job.type !== type) return; // игрок успел уволиться, пока грузилась модель
  // owner обязателен: без него игра считала служебную фуру чужой и писала «Это не ваш транспорт»
  const v = new Vehicle(model, type === 'truck' ? '#3f3e45' : '#1f253b', s.x, s.z, Math.random() * 6.28, { kind: 'job', owner: G.profile.name, jobOf: G.profile.name, locked: false, y: s.y });
  G.job.vehicle = v;
  if (type === 'truck') { G.job.cls = TRUCK_CLASS[cls] ? cls : 'truck'; if (TRUCK_CLASS[G.job.cls].trailer) { G.job.trailer = makeTrailer(v); trailerTick(gp, 0.016); } }
  G.job.base = { x: base.x, z: base.z };
  G.job.step = -1;
  G.job.target = { x: s.x, z: s.z };
  const vname = CAR_MODELS[model]?.name || 'машина';
  gp.jobText(type === 'truck' ? `Сядьте в фуру: ${vname} (метка на карте)` : `Сядьте в инкассаторскую машину: ${vname} (метка на карте)`);
  chat.info(`[Работа] Вас ждёт ${vname}. Она отмечена на карте жёлтой меткой.`);
  gp.setJobTarget(s.x, s.z);
}

const nearestPoi = (type, x, z) => {
  const l = G.world.pois.filter((q) => q.type === type && Number.isFinite(q.x));
  let b = null, bd = 1e9;
  for (const q of l) { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; b = q; } }
  return b;
};

// ---------- автоугонщик ----------
function thiefNext(gp) {
  const j = G.job, w = G.world, pl = G.player;
  if (j.stolen) { if (G.player.vehicle === j.stolen) gp.exitVehicle(true); try { j.stolen.dispose(); } catch { /* машина уже пропала из карты */ } j.stolen = null; }
  const base = nearestPoi('thief', pl.x, pl.z) || { x: pl.x, z: pl.z };
  const s = gp.roadSpotNear(base.x + rand(-60, 60), base.z + rand(-60, 60)) || { x: base.x + 20, z: base.z + 20, y: base.y };
  let pool = carModels().filter((m) => !j.lastModel || m !== j.lastModel);
  // каждый четвёртый заказ — дорогая машина: риск больше, но и платят за неё в разы больше
  j.n = (j.n || 0) + 1;
  const rich = j.n % 4 === 0;
  if (rich) { const dear = pool.filter((m) => (CAR_MODELS[m]?.price || 0) >= 40000); if (dear.length) pool = dear; }
  const model = pick(pool.length ? pool : carModels());
  j.lastModel = model;
  const v = new Vehicle(model, pick(['#1f253b', '#661c26', '#20202c', '#46597a', '#3f3e45', '#223457']), s.x, s.z, Math.random() * 6.28, { kind: 'parked', locked: true, y: s.y });
  j.stolen = v; j.step = 0; j.paid = false; j.rich = rich;
  j.target = { x: s.x, z: s.z };
  gp.setJobTarget(s.x, s.z);
  gp.jobText(`Найдите машину и угоните её (${j.count + 1})`);
  const price = carWorth(v);
  chat.info(`[Угон] ${rich ? 'Дорогой заказ! ' : 'Есть заказ: '}${carName(v)} — оценка ${fmtMoney(price)} без дороги до гаража. Машина отмечена на карте.`);
}

const carName = (v) => v?.spec?.name || v?.model || 'машина';
// Сколько стоит угнанная машина. Раньше платили почти одинаково и за разбитую мелочь, и за спорткар
// за полтора миллиона — оценка упиралась в потолок $4 200, и угонять дорогую машину смысла не было.
// Теперь платят настоящую долю от стоимости: дешёвая машина — $3 000, дорогая — до $16 000.
const carWorth = (v) => Math.max(3000, Math.min(16000, Math.round(((v?.spec?.price || 20000) * 0.11) / 100) * 100));
// во сколько заказ оценивается для игрока: та же цена плюс дорога до гаража
const carDeal = (v, way) => Math.round((carWorth(v) + Math.max(0, way) * 1.6) / 50) * 50;
// розыск растёт вместе с ценой машины: за дешёвую — две звезды, за дорогую — три
const starsFor = (v) => ((v?.spec?.price || 20000) >= 60000 ? 3 : 2);

// ---------- дальнобойщик ----------
// Сколько платят за рейс без премий: раньше формула была $1 500 + $1,5 за метр, и рейс через весь
// штат приносил меньше, чем час работы таксиста. Теперь $2 000 + $2,2 за метр, и это без премий.
const truckPay = (way) => Math.round((2000 + Math.max(0, way) * 2.2) / 50) * 50;
function truckNext(gp) {
  const j = G.job, w = G.world, v = j.vehicle;
  if (j.phase === 'return') { j.phase = 'out'; j.dest = j.base; }
  else {
    // куда везти: самая дальняя отсюда точка, куда вообще можно доехать
    const kinds = ['loader', 'station', 'gas', 'dealer', 'cityhall', 'truck'];
    const pool = w.pois.filter((q) => kinds.includes(q.type) && Number.isFinite(q.x) && Math.hypot(q.x - v.x, q.z - v.z) > (w.gta ? 1200 : 260));
    const far = pool.length ? pool : w.pois.filter((q) => Number.isFinite(q.x));
    const dst = pick(far);
    const s = gp.roadSpotNear(dst.x, dst.z) || { x: dst.x, z: dst.z };
    j.dest = { x: s.x, z: s.z, name: dst.name || 'Точка' };
    j.phase = 'return';
  }
  j.way = Math.hypot(j.dest.x - v.x, j.dest.z - v.z);
  j.cargo = j.phase === 'return'; // груз только на пути туда, обратно едем пустые
  j.cargoKind = j.cargo ? pick(CARGO) : null;
  j.hp0 = v.hp;
  j.goAt = G.time;
  gp.setJobTarget(j.dest.x, j.dest.z);
  const est = Math.round(truckPay(j.way) * (TRUCK_CLASS[j.cls]?.mul || 1) * (j.cargoKind?.mul || 1) / 50) * 50;
  gp.jobText(j.phase === 'return' ? `Везите груз (${j.cargoKind?.name || '—'}): ${j.dest.name} · ${Math.round(j.way)} м · оплата ~${fmtMoney(est)}` : `Обратный рейс на базу · ${Math.round(j.way)} м`);
  chat.info(`[Автобаза] Груз принят. Пункт назначения: ${j.dest.name || 'база'}, ${Math.round(j.way)} м. Оплата за рейс около ${fmtMoney(est)}${j.streak > 1 ? ` · серия ${j.streak} даёт надбавку` : ''}.`);
}

// ---------- охранник инкассатора ----------
function guardNext(gp) {
  const j = G.job, w = G.world, v = j.vehicle;
  const kinds = ['bank', 'shop', 'gas', 'casino'];
  if (!j.route) {
    j.route = [];
    for (let i = 0; i < 4; i++) {
      const pool = w.pois.filter((q) => kinds.includes(q.type) && Number.isFinite(q.x));
      const far = pool.filter((q) => { const d = Math.hypot(q.x - v.x, q.z - v.z); return d > 250 && d < 2600 && !j.route.some((r) => Math.hypot(r.x - q.x, r.z - q.z) < 200); });
      const dst = pick(far.length ? far : pool);
      const s = gp.roadSpotNear(dst.x, dst.z) || { x: dst.x, z: dst.z };
      j.route.push({ x: s.x, z: s.z, name: dst.name || 'Точка' });
    }
    j.stop = 0; j.attackAt = randi(1, 3); j.attackDone = false;
  }
  if (j.stop >= j.route.length) { j.dest = j.base; j.phase = 'return'; }
  else { j.dest = j.route[j.stop]; j.phase = 'stop'; }
  gp.setJobTarget(j.dest.x, j.dest.z);
  gp.jobText(j.phase === 'return' ? 'Вернитесь в банк за премией' : `Точка ${j.stop + 1}/${j.route.length}: ${j.dest.name}`);
}

// нападение на инкассацию
function guardAttack(gp) {
  const j = G.job, v = j.vehicle;
  const n = G.world.gta ? 2 : 2;
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), r = rand(9, 16);
    const ped = new Ped(pick(civilSkins()), { kind: 'npc' });
    ped.x = v.x + Math.cos(a) * r; ped.z = v.z + Math.sin(a) * r; ped.y = v.y;
    ped.attack = G.player; ped.hostile = true;
    (j.thugs ||= []).push(ped);
  }
  chat.addLine('[Инкассация] Нападение! Не останавливайтесь и уходите.', '#ff6b6b');
  notify('На инкассацию напали — увозите машину!', 'err', 4000);
  sfx.wanted?.();
}

// ---------- каждый кадр ----------
export function updateExtra(gp, dt) {
  const j = G.job, pl = G.player, v = j.vehicle, t = j.target;
  if (j.type === 'truck') trailerTick(gp, dt); // прицеп едет следом за тягачом
  const d = t ? Math.hypot(t.x - pl.x, t.z - pl.z) : 1e9;

  if (j.type === 'thief') {
    const c = j.stolen;
    // Раньше сорванный заказ заканчивал всю смену. Теперь работа продолжается: берём следующий заказ,
    // сбивается только серия (а с ней и надбавка за неё) — так честнее и не обидно.
    if (!c || !c.group?.parent) { notify('Машина потерялась — берём следующий заказ', 'err', 3500); j.streak = 0; thiefNext(gp); return; }
    if (c.hp <= 120) { notify('Машина разбита — заказ сорван, берём следующий', 'err', 3500); j.streak = 0; thiefNext(gp); return; }
    if (j.step === 0) {
      if (d < 3.2 && !pl.vehicle) gp.setAction({ label: 'Угнать машину', fn: () => extraAct(gp) }, 'Угнать машину');
      else gp.setAction(null);
      if (pl.vehicle === c) { j.step = 1; thiefDeliver(gp); }
      return;
    }
    if (pl.vehicle !== c) { gp.jobText(`Вернитесь в угнанную машину · оценка ${fmtMoney(carWorth(c))}`); j.target = { x: c.x, z: c.z }; return; }
    const dd = Math.hypot(j.dest.x - c.x, j.dest.z - c.z);
    if (dd < 9 && Math.abs(c.speed) < 2) {
      const way = j.way || dd;
      const whole = c.hp > (j.hp0 || 1000) - 60;              // машина почти не пострадала
      const took = (G.time - (j.tookAt ?? G.time) + 1440) % 1440;
      const quick = took < 4;                                   // сдал за четыре игровые минуты
      const base = carDeal(c, way);
      let pay = base, plus = [];
      if (whole) { pay *= 1.2; plus.push('машина цела +20 %'); }
      if (quick) { pay *= 1.15; plus.push('быстро +15 %'); }
      j.streak = (j.streak || 0) + 1;
      if (j.streak > 1) { const k = Math.min(0.5, (j.streak - 1) * 0.1); pay *= 1 + k; plus.push(`серия ${j.streak} +${Math.round(k * 100)} %`); }
      pay = Math.min(20000, Math.round(pay / 50) * 50);
      j.earned += pay; j.count++; gp.addMoney(pay, 'за угон');
      chat.sys(`[Угон] Машина сдана: ${carName(c)}. Оплата ${fmtMoney(pay)}${plus.length ? ` (${plus.join(', ')})` : ''}. Следующий заказ уже готов.`);
      if (j.streak === 5) { chat.addLine('[Угон] Пять машин подряд без срыва — так держать!', '#ffd43b'); notify('Серия из пяти угонов подряд: платят больше', 'ok', 4000); }
      sfx.money();
      thiefNext(gp);
    } else {
      gp.jobText(`Везите машину в гараж · ${Math.round(dd)} м · оценка ${fmtMoney(carDeal(c, j.way || dd))}`);
    }
    return;
  }

  // дальнобойщик и инкассатор: сначала сесть в служебную машину
  gp.setAction(null);
  // модель машины ещё грузится — job.vehicle пока нет. Раньше здесь игра падала с ошибкой
  // «Cannot read properties of undefined», и работа дальнобойщика срывалась на ровном месте.
  if (!v) { gp.jobText(j.type === 'truck' ? 'Готовим фуру…' : 'Готовим машину…'); return; }
  if (j.step === -1) { if (pl.vehicle === v) { j.step = 0; if (j.type === 'truck') truckNext(gp); else guardNext(gp); } return; }
  if (pl.vehicle !== v) {
    gp.jobText('Вернитесь в рабочую машину');
    j.target = { x: v.x, z: v.z };
    j.away = (j.away || 0) + dt;
    if (j.away > 120) { notify('Вы слишком долго отсутствовали — работа окончена', 'err'); gp.quitJob(); }
    return;
  }
  j.away = 0;
  if (!j.dest) { if (j.type === 'truck') truckNext(gp); else guardNext(gp); if (!j.dest) return; } // маршрут ещё не задан — не падаем, а задаём
  const dd = Math.hypot(j.dest.x - v.x, j.dest.z - v.z);
  if (j.type === 'guard' && j.phase === 'stop' && j.stop === j.attackAt && !j.attackDone && dd < 160) { j.attackDone = true; guardAttack(gp); }

  if (j.type === 'truck') {
    if (dd < 12 && Math.abs(v.speed) < 3) {
      if (j.phase === 'return') {
        const way = j.way || 0, hurt = Math.max(0, (j.hp0 ?? v.hp) - v.hp), whole = hurt === 0;
        const took = (G.time - (j.goAt ?? G.time) + 1440) % 1440, quick = took < 12; // рейс без долгих остановок
        let pay = (2000 + way * 2.2) * (TRUCK_CLASS[j.cls]?.mul || 1) * (j.cargoKind?.mul || 1), plus = [];
        if (j.cargoKind?.mul > 1) plus.push(`${j.cargoKind.name} ×${j.cargoKind.mul}`);
        if (hurt > 0) { const cut = Math.max(0.5, 1 - (hurt / 300) * (j.cargoKind?.fragile ?? 1)); pay *= cut; if (cut < 1) plus.push(`груз повреждён −${Math.round((1 - cut) * 100)} %`); }
        if (whole) { pay *= 1.2; plus.push('груз цел +20 %'); }
        if (quick) { pay *= 1.15; plus.push('быстро +15 %'); }
        if (way > (G.world.gta ? 2000 : 600)) { pay *= 1.1; plus.push('дальний рейс +10 %'); }
        j.streak = (j.streak || 0) + 1;
        if (j.streak > 1) { const k = Math.min(0.5, (j.streak - 1) * 0.1); pay *= 1 + k; plus.push(`серия ${j.streak} +${Math.round(k * 100)} %`); }
        if (hurt >= 40) j.streak = 0;
        pay = Math.min(j.cls === 'rig' ? 26000 : 22000, Math.round(pay / 50) * 50);
        j.earned += pay; j.count++;
        gp.addMoney(pay, `за рейс · ${Math.round(way)} м${plus.length ? ' · ' + plus.join(', ') : ''}`);
        G.biz?.sale(pay); // долю с оплаты получает владелец ближайшего склада, если он есть
        chat.sys(`[Автобаза] Груз доставлен. Оплата ${fmtMoney(pay)}${plus.length ? ` (${plus.join(', ')})` : ''}.`);
        if (j.streak === 5) { chat.addLine('[Автобаза] Пять рейсов подряд без единой царапины — так держать!', '#ffd43b'); notify('Серия из пяти целых рейсов: платят больше', 'ok', 4000); }
        sfx.money();
        truckNext(gp);
      } else {
        j.earned += 800; gp.addMoney(800, 'за подачу машины');
        truckNext(gp);
      }
    } else {
      gp.jobText(`${j.phase === 'return' ? 'Везите груз' : 'Возвращайтесь на базу'} · ${Math.round(dd)} м`);
    }
    return;
  }

  // инкассатор
  if (dd < 12 && Math.abs(v.speed) < 3) {
    if (j.phase === 'stop') {
      const pay = randi(900, 1400);
      j.earned += pay; j.count++; gp.addMoney(pay, 'за охрану точки');
      chat.info(`[Инкассация] Точка ${j.stop + 1} сдана. Оплата ${fmtMoney(pay)}.`);
      sfx.money(); j.stop++; guardNext(gp);
    } else {
      const hurt = Math.max(0, (j.hp0 ?? v.hp) - v.hp), bonus = hurt < 120 ? 2500 : 1200;
      j.earned += bonus; gp.addMoney(bonus, hurt < 120 ? 'за маршрут · машина цела' : 'за маршрут');
      chat.sys(`[Инкассация] Маршрут пройден. Премия ${fmtMoney(bonus)}. Новый маршрут готов.`);
      sfx.money();
      j.route = null; j.thugs?.forEach((p) => p.dispose?.()); j.thugs = [];
      guardNext(gp);
    }
  } else {
    gp.jobText(`${j.phase === 'return' ? 'В банк за премией' : 'Везите деньги'} · ${Math.round(dd)} м`);
  }
}

function thiefDeliver(gp) {
  const j = G.job, w = G.world, c = j.stolen;
  // гараж, куда сдают машину: самая дальняя точка приёма, но в пределах разумного
  const l = w.pois.filter((q) => q.type === 'thief' && Number.isFinite(q.x));
  let dst = l.length ? pick(l) : { x: c.x + 400, z: c.z + 400 };
  if (l.length > 1) { const far = l.map((q) => ({ q, d: Math.hypot(q.x - c.x, q.z - c.z) })).filter((o) => o.d > 300 && o.d < 4000); if (far.length) dst = far.sort((a, b) => a.d - b.d)[0].q; }
  const s = gp.roadSpotNear(dst.x, dst.z) || { x: dst.x, z: dst.z };
  j.dest = { x: s.x, z: s.z, name: dst.name || 'Гараж' };
  j.way = Math.hypot(j.dest.x - c.x, j.dest.z - c.z);
  gp.setJobTarget(s.x, s.z);
  gp.jobText(`Везите угнанную машину в гараж: ${j.dest.name} · ${Math.round(j.way)} м`);
  chat.info(`[Угон] Розыск! Везите машину в гараж и не попадайтесь патрулю. ${Math.round(j.way)} м.`);
}

// действие по кнопке «Угнать машину»
export function extraAct(gp) {
  const j = G.job, c = j.stolen;
  if (!j || j.type !== 'thief' || !c) return;
  c.locked = false; c.stolen = true; c.engine = true;
  sfx.door?.();
  j.tookAt = G.time; j.hp0 = c.hp;
  const stars = starsFor(c);
  G.crime?.commit?.('Угон автомобиля', stars);
  j.step = 1;
  if (stars > 2) chat.addLine(`[Угон] Машина дорогая — розыск ${stars} звезды. Зато и платят за неё в разы больше.`, '#ffd43b');
  thiefDeliver(gp);
}

// ---------- конец смены ----------
export function endExtra(gp) {
  const j = G.job;
  if (!j?.extra) return;
  if (j.stolen) { if (G.player.vehicle === j.stolen) gp.exitVehicle(true); j.stolen.dispose(); j.stolen = null; }
  if (j.vehicle) { if (G.player.vehicle === j.vehicle) gp.exitVehicle(true); j.vehicle.dispose(); j.vehicle = null; }
  if (j.trailer) { try { G.scene.remove(j.trailer); } catch { /* уже убран */ } j.trailer = null; }
  for (const p of j.thugs || []) p.dispose?.();
  j.thugs = null;
}

export { LABEL };
