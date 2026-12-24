// Тюнинг: ступени, цвета и цены. Файл один для игры и сервера: server/tunes.js — точная копия (следит tools/tests/tuning.test.mjs).
// В машине тюнинг лежит так: tn = { e, b, g, h, t, n, w } — двигатель, тормоза, шины, посадка, стёкла, неон, диски; pl — номер.
export const PARTS = {
  e: { name: 'Двигатель', lv: ['Заводской', 'Чип-тюнинг', 'Спорт', 'Гоночный'], pct: [0, 0.05, 0.1, 0.18], min: [0, 1500, 4000, 9000] },
  b: { name: 'Тормоза', lv: ['Заводские', 'Уличные', 'Спортивные', 'Керамика'], pct: [0, 0.02, 0.04, 0.07], min: [0, 600, 1500, 3500] },
  g: { name: 'Шины', lv: ['Заводские', 'Уличные', 'Полуслик', 'Слик'], pct: [0, 0.02, 0.04, 0.07], min: [0, 600, 1500, 3500] },
  h: { name: 'Посадка', lv: ['Заводская', 'Ниже на 3 см', 'Ниже на 6 см', 'В пол'], pct: [0, 0.01, 0.015, 0.02], min: [0, 500, 900, 1500] },
  t: { name: 'Стёкла', lv: ['Заводские', 'Лёгкая тонировка', 'Тёмная', 'В ноль'], pct: [0, 0, 0, 0], min: [0, 800, 1500, 2500] },
};
export const NEON = ['', '#ff2d3d', '#ff8a1e', '#ffe14a', '#3dff6a', '#28e0ff', '#3a6bff', '#b04bff', '#ff4fc8', '#ffffff'], NEON_PRICE = 3500;
export const RIMS = ['', '#1a1b1e', '#f2f2f2', '#e0a12a', '#d62635', '#2f6fe0', '#37b257', '#a24be0'], RIM_PRICE = 1500;
export const PAINT = { '': 500, m: 4000, p: 9000 }; // цвет и покрытие: обычное, матовое, перламутр
export const PLATE_RE = /^[ABEKMHOPCTYX]\d{3}[ABEKMHOPCTYX]{2}\d{2,3}$/;
const LET = 'ABEKMHOPCTYX', REG = [77, 99, 177, 23, 50, 78, 161, 197, 116, 16, 61, 96];
export const PLATE_NEW = 500; // случайный номер
const lvl = (v, n) => { const k = Math.trunc(Number(v)); return k > 0 && k < n ? k : 0; };
// чистая запись: лишнего и нулей нет
export function cleanTune(q) { const o = {}; if (!q || typeof q !== 'object') return o; for (const k of Object.keys(PARTS)) { const v = lvl(q[k], 4); if (v) o[k] = v; } const n = lvl(q.n, NEON.length), w = lvl(q.w, RIMS.length); if (n) o.n = n; if (w) o.w = w; return o; }
// цена ступени — доля цены машины, но не меньше минимума; у эксклюзивов цена берётся как у машины за $120 000
export const partPrice = (k, l, car) => (l ? Math.round(Math.max(PARTS[k].min[l], Math.min(car > 0 ? car : 120000, 500000) * PARTS[k].pct[l]) / 50) * 50 : 0);
export function randomPlate(rnd = Math.random) { const L = () => LET[Math.floor(rnd() * LET.length)]; return L() + String(1 + Math.floor(rnd() * 999)).padStart(3, '0') + L() + L() + REG[Math.floor(rnd() * REG.length)]; }
// красивые номера дороже: 777, 001, 100, три одинаковые буквы
export function platePrice(pl) {
  if (!PLATE_RE.test(pl)) return 0; const d = pl.slice(1, 4), l = pl[0] + pl.slice(4, 6); let p = 10000;
  if (d === '777') p = 90000; else if (/^(.)\1\1$/.test(d)) p = 60000; else if (/^00\d$/.test(d)) p = 45000; else if (/^\d00$/.test(d)) p = 30000; else if (d[0] === d[2]) p = 18000;
  if (l[0] === l[1] && l[1] === l[2]) p += 40000; return p;
}
// счёт за переделку: было → стало. Вернуть заводское можно бесплатно
export function tuneBill(car, was, want) {
  const a = cleanTune(was.tn), b = cleanTune(want.tn), rows = [];
  for (const k of Object.keys(PARTS)) if ((b[k] || 0) !== (a[k] || 0)) rows.push([PARTS[k].name + ': ' + PARTS[k].lv[b[k] || 0], partPrice(k, b[k] || 0, car)]);
  if ((b.n || 0) !== (a.n || 0)) rows.push([b.n ? 'Неон' : 'Без неона', b.n ? NEON_PRICE : 0]); if ((b.w || 0) !== (a.w || 0)) rows.push(['Диски', b.w ? RIM_PRICE : 0]);
  if (want.color && want.color !== was.color) rows.push([{ m: 'Матовая краска', p: 'Перламутр' }[want.color[7]] || 'Покраска', PAINT[want.color[7] || ''] ?? 0]);
  if (want.pl && want.pl !== was.pl) rows.push(want.pl === 'new' ? ['Номер: случайный', PLATE_NEW] : ['Номер ' + want.pl, platePrice(want.pl)]);
  return { rows, sum: rows.reduce((s, r) => s + r[1], 0) };
}
// множители для физики
export function tuneK(tn) { const { e = 0, b = 0, g = 0 } = tn || {}; return { acc: [1, 1.07, 1.14, 1.22][e], top: [1, 1.03, 1.06, 1.1][e], brk: [1, 1.15, 1.3, 1.5][b], grip: [1, 1.05, 1.1, 1.16][g] }; }
// то, что видно другим, одной строкой: «h2n3w1t2»
export const tuneStr = (tn) => ['h', 't', 'n', 'w'].map((k) => (tn?.[k] ? k + tn[k] : '')).join('');
export const parseTune = (s) => cleanTune(Object.fromEntries((String(s || '').match(/[htnw]\d/g) || []).map((x) => [x[0], +x[1]])));
