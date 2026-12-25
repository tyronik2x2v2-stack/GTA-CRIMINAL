// Обслуживание машины: моторное масло, тормозные колодки, шины и аккумулятор.
// У каждой своей машины эти четыре детали изнашиваются по мере езды, и каждая по-своему портит жизнь:
// старое масло съедает мощность и сам двигатель, стёртые колодки удлиняют тормозной путь, лысые шины
// хуже держат дорогу (а в дождь и гололёд — совсем плохо), а севший аккумулятор зимой не даёт завестись.
// Чинится всё в мастерской за деньги; состояние хранится в самой машине и ездит вместе с ней.
import { G, clamp } from './state.js';
import { notify } from './ui.js';
import { sfx } from './audio.js';
import { chat } from './chat.js';
import { isWinter } from './winter.js';

// life — на сколько километров хватает новой детали (по game-километрам), price — цена замены
export const PARTS = [
  { k: 'oil', name: 'Моторное масло', short: 'Масло', price: 900, life: 26, ico: '🛢' },
  { k: 'pads', name: 'Тормозные колодки', short: 'Колодки', price: 1400, life: 20, ico: '🛑' },
  { k: 'tyres', name: 'Шины', short: 'Шины', price: 2200, life: 24, ico: '🛞' },
  { k: 'batt', name: 'Аккумулятор', short: 'Аккумулятор', price: 1800, life: 34, ico: '🔋' },
];
export const PART = Object.fromEntries(PARTS.map((p) => [p.k, p]));
export const NEW = 100;      // новая деталь
export const BAD = 30;       // с этого состояния деталь уже мешает и о ней стоит сказать
export const FULL_PRICE = 5200; // полное ТО дешевле, чем всё по отдельности

// Новая машина (или машина без записи об обслуживании) — всё новое.
export const freshSvc = () => ({ oil: NEW, pads: NEW, tyres: NEW, batt: NEW, km: 0 });

// Запись об обслуживании машины: есть только у своих машин из гаража. У чужих, служебных и
// прокатных машин её нет — они всегда исправны, и это правильно.
export function svcOf(v) {
  const rec = v && v.rec;
  if (!rec) return null;
  if (!rec.svc || typeof rec.svc !== 'object') rec.svc = freshSvc();
  for (const p of PARTS) if (!Number.isFinite(rec.svc[p.k])) rec.svc[p.k] = NEW;
  if (!Number.isFinite(rec.svc.km)) rec.svc.km = 0;
  return rec.svc;
}

// Насколько деталь ещё жива, 0..1
const life = (s, k) => clamp((s?.[k] ?? NEW) / NEW, 0, 1);

// Что обслуживание делает с машиной прямо сейчас. Числа спокойные: свежая машина едет точно так же,
// как и раньше, а убитая — заметно хуже.
export function svcPerf(v) {
  const s = svcOf(v);
  if (!s) return { acc: 1, top: 1, brake: 1, grip: 1, alive: false };
  const oil = life(s, 'oil'), pads = life(s, 'pads'), tyres = life(s, 'tyres');
  return {
    alive: true,
    acc: 0.72 + 0.28 * clamp(oil / 0.3, 0, 1),      // старое масло — двигатель не тянет
    top: 0.80 + 0.20 * clamp(oil / 0.3, 0, 1),
    brake: 0.55 + 0.45 * clamp(pads / 0.3, 0, 1),   // стёртые колодки — тормозной путь длиннее
    grip: 0.62 + 0.38 * clamp(tyres / 0.3, 0, 1),   // лысые шины — машина не держит дорогу
  };
}

// Насколько плох аккумулятор с учётом мороза: зимой он садится быстрее и заводит хуже.
export function batteryCold(s) {
  const b = life(s, 'batt');
  return isWinter() ? clamp(b - 0.25, 0, 1) : b;
}

// ---------- износ ----------
let warnT = 0;

// Раз в кадр, пока игрок едет на своей машине: накатываем километры и снашиваем детали.
export function serviceTick(v, dt) {
  const s = svcOf(v);
  if (!s) return;
  const km = Math.abs(v.speed) * dt / 1000;         // скорость в м/с → километры
  if (km > 0) {
    s.km += km;
    s.oil = clamp(s.oil - km * (NEW / PART.oil.life), 0, NEW);
    s.tyres = clamp(s.tyres - km * (NEW / PART.tyres.life) * (1 + (v.skidK || 0) * 1.5), 0, NEW);
    s.pads = clamp(s.pads - km * (NEW / PART.pads.life) * (1 + (v.brakeK || 0) * 3), 0, NEW);
    // аккумулятор больше всего садится на коротких поездках и на морозе
    s.batt = clamp(s.batt - km * (NEW / PART.batt.life) * (isWinter() ? 2.2 : 1), 0, NEW);
  }
  // совсем старое масло убивает двигатель
  if (s.oil < 12 && v.engine) v.hp = Math.max(0, v.hp - dt * (12 - s.oil) * 0.12);
  warnT -= dt;
  if (warnT <= 0) { warnT = 25; warn(v, s); }
}

// Предупреждение: говорим один раз и только про самое больное место.
function warn(v, s) {
  if (G.player?.vehicle !== v) return;
  let worst = null;
  for (const p of PARTS) if (s[p.k] < BAD && (!worst || s[p.k] < s[worst.k])) worst = p;
  if (!worst) return;
  const pct = Math.round(s[worst.k]);
  notify(`${worst.ico} ${worst.name}: износ ${100 - pct} %. Заедьте в мастерскую`, 'err', 5000);
}

// ---------- мастерская ----------
export const serviceState = (v) => {
  const s = svcOf(v);
  return s ? PARTS.map((p) => ({ ...p, now: Math.round(s[p.k]), bad: s[p.k] < BAD })) : [];
};

// Заменить одну деталь или всё сразу. Деньги снимает gameplay.spend — так же, как за бензин и ремонт.
export function serviceDo(v, key) {
  const s = svcOf(v);
  if (!s) return { ok: false, why: 'Обслуживать можно только свою машину из гаража' };
  if (Math.abs(v.speed) > 1) return { ok: false, why: 'Остановитесь' };
  const all = key === 'all' ? PARTS.filter((p) => priceOf(p, s[p.k]) > 0) : PARTS.filter((p) => p.k === key);
  if (!all.length) return { ok: false, why: key === 'all' ? 'Менять пока нечего' : 'Неизвестная деталь' };
  let sum = 0;
  for (const p of all) sum += priceOf(p, s[p.k]);
  if (key === 'all') sum = Math.min(sum, FULL_PRICE);
  if (sum <= 0) return { ok: false, why: 'Менять пока нечего' };
  return { ok: true, sum, list: all.map((p) => p.k), names: all.map((p) => p.short) };
}

// Цена замены: чем сильнее изношена деталь, тем дороже работа.
export const priceOf = (p, now) => (now > 92 ? 0 : Math.round((p.price * (0.55 + 0.45 * (1 - now / NEW))) / 50) * 50);

// Применить оплаченное обслуживание.
export function serviceApply(v, keys) {
  const s = svcOf(v);
  if (!s) return;
  for (const k of keys) if (s[k] != null) s[k] = NEW;
  if (keys.includes('oil')) v.hp = Math.min(1000, v.hp + 120); // свежее масло — двигателю легче
  sfx.money();
  chat.me(G.profile.name, 'обслужил машину в мастерской');
}

// Короткая строка для спидометра: что скоро потребует замены.
export function serviceBadge(v) {
  const s = svcOf(v);
  if (!s) return null;
  let worst = null;
  for (const p of PARTS) if (!worst || s[p.k] < s[worst.k]) worst = p;
  if (!worst || s[worst.k] >= 55) return null;
  return { text: worst.short + ' ' + Math.round(s[worst.k]) + '%', bad: s[worst.k] < BAD, k: worst.k };
}

// Заводится ли машина: севший аккумулятор зимой — отдельная беда.
export function startEngine(v) {
  const s = svcOf(v);
  if (!s) return { ok: true };
  const b = batteryCold(s);
  if (b >= 0.35) return { ok: true, slow: b < 0.55 };
  // чем хуже аккумулятор, тем меньше шансов с первого раза
  if (Math.random() < 0.35 + b) return { ok: true, slow: true };
  s.batt = clamp(s.batt - 1.5, 0, NEW);
  return { ok: false, why: isWinter() ? 'Аккумулятор замёрз и не крутит стартер. Попробуйте ещё раз или поменяйте его в мастерской' : 'Аккумулятор разряжен — стартер не крутит. Поменяйте его в мастерской' };
}

export default { PARTS, svcOf, svcPerf, serviceTick, serviceDo, serviceApply, serviceBadge, startEngine, freshSvc, priceOf, serviceState };
