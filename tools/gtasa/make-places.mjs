#!/usr/bin/env node
// Расстановка объектов VEXORIUM на карте GTA SA. Берёт точки входа и коллизии из приватного пакета,
// проверяет, что в точке есть земля и свободное место, и пишет www/js/gtasa-places.js (только координаты).
// node tools/gtasa/make-places.mjs --package <папка пакета>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Collision } from '../../www/js/gtasa-col.js';
import { Paths } from '../../www/js/gtasa-paths.js';
const i = process.argv.indexOf('--package'), root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), pkg = i > 0 ? process.argv[i + 1] : path.join(root, 'www/assets/gtasa');
const m = JSON.parse(fs.readFileSync(path.join(pkg, 'manifest.json'))), buf = (f) => { const b = fs.readFileSync(path.join(pkg, f)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const P = new Paths(buf('paths.bin')), C = new Collision('', m.cell, new Set(m.col), m.water);
C.at = function (x, z) { const k = this.key(x, z); if (!this.cells.has(k) && this.keys.has(k)) { this.cells.set(k, this.index(k, buf(`col/${k}.bin`))); if (this.cells.size > 60) this.cells.delete(this.cells.keys().next().value); } return this.cells.get(k); };
const r2 = (v) => Math.round(v * 100) / 100;
// видимая земля: высота ближайшего к y треугольника, обращённого вверх (точка внутри закрытого здания не подойдёт)
const hdc = new Map();
function hd(c) {
  if (hdc.has(c)) return hdc.get(c); const f = buf(`hd/${c}.bin`), hl = new Uint32Array(f, 0, 1)[0], h = JSON.parse(new TextDecoder().decode(new Uint8Array(f, 4, hl))), o = 4 + hl, out = [];
  for (const g of h.g) { const V = new Uint16Array(f, o + g.v, g.n * 8), I = new (g.w === 4 ? Uint32Array : Uint16Array)(f, o + g.i, g.all), q = (j, k) => h.o[k] + V[j * 8 + k] * h.s;
    for (let t = 0; t < I.length; t += 3) { const [a, b, c2] = [I[t], I[t + 1], I[t + 2]], ax = q(a, 0), az = q(a, 2), bx = q(b, 0), bz = q(b, 2), cx = q(c2, 0), cz = q(c2, 2), n = (bz - az) * (cx - ax) - (bx - ax) * (cz - az); if (n > 1e-3 || g.k && n < -1e-3) out.push(ax, q(a, 1), az, bx, q(b, 1), bz, cx, q(c2, 1), cz, n); } }
  if (hdc.size > 8) hdc.delete(hdc.keys().next().value); hdc.set(c, out); return out;
}
function visible(x, y, z) {
  for (const [c, b] of Object.entries(m.cells.hd)) { if (x < b[0] || x > b[3] || z < b[2] || z > b[5]) continue; const T = hd(c);
    for (let t = 0; t < T.length; t += 10) { const n = T[t + 9], u = ((T[t + 5] - z) * (T[t + 6] - x) - (T[t + 3] - x) * (T[t + 8] - z)) / n, v = ((T[t + 8] - z) * (T[t] - x) - (T[t + 6] - x) * (T[t + 2] - z)) / n; if (u < 0 || v < 0 || u + v > 1) continue; if (Math.abs(u * T[t + 1] + v * T[t + 4] + (1 - u - v) * T[t + 7] - y) < 0.35) return true; } }
  return false;
}
// координаты GTA: x на восток, y на север, h — примерная высота (не задана — по ближайшему узлу дорог)
function spot(x, y, h = null, R = 14, rad = 0.6, road = false) {
  const z = -y; if (h == null) { const a = P.nearest(x, z, null, true), b = P.nearest(x, z, null, false), d = (q) => (q < 0 ? 1e9 : Math.hypot(P.x(q) - x, P.z(q) - z)); h = P.y(d(a) < d(b) ? a : b) + 1; }
  // сначала ищем место вне проезжей части, потом — любое свободное
  for (const any of road ? [1] : [0, 1]) for (let r = 0; r <= R; r += 0.75) for (let a = 0; a < Math.max(1, r * 6); a++) {
    const t = a / Math.max(1, r * 6) * Math.PI * 2, px = x + Math.cos(t) * r, pz = z + Math.sin(t) * r, f = C.floor(px, pz, h + 1.2, 1);
    if (f == null || Math.abs(f - h) > 4 || (C.waterY(px, pz) ?? -99) > f + 0.3 || C.collide(px, pz, rad, f, 0.5, 1.7).hit || C.ceiling(px, pz, f) < f + 1.9) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) => Math.abs((C.floor(px + u, pz + v, f, 1) ?? -99) - f) > 0.7)) continue;
    if (!visible(px, f, pz)) continue;
    if (!any) { const q = P.road(px, pz, f, 30); if (q && q.d < q.half + 0.8) continue; }
    return { x: r2(px), y: r2(f), z: r2(pz) };
  }
  throw new Error(`Нет свободного места у ${x}, ${y}`);
}
const ext = m.enex.filter((e) => !e.int), near = (name, x, y) => { const l = ext.filter((e) => e.name === name).sort((a, b) => Math.hypot(a.p[0] - x, a.p[2] + y) - Math.hypot(b.p[0] - x, b.p[2] + y)); if (!l[0]) throw new Error('Нет входа ' + name); return l[0]; };
const used = new Set(), door = (name, x, y) => { const e = near(name, x, y); used.add(e); return spot(e.out[0], -e.out[2], e.out[1] + 0.2, 6, 0.45); };
const pois = [], poi = (type, name, p, color, icon) => { pois.push({ type, name, ...p, color, icon }); return p; };

poi('cityhall', 'Мэрия Лос-Сантоса', spot(1481, -1768), '#ffd24d', 'М');
const bank = poi('bank', 'Банк Малхолланд', spot(1457, -1011), '#3ddc84', '$'); poi('bank', 'Банк Сан-Фиерро', spot(-1980, 660), '#3ddc84', '$'); poi('bank', 'Банк Лас-Вентурас', spot(2490, 918), '#3ddc84', '$');
for (const [n, x, y] of [['X7_11B', 1834, -1843], ['X7_11S', 1352, -1758], ['X7_11B', 1315, -898], ['X711S2', 1000, -920], ['X7_11S', 2194, 1991], ['X7_11B', 2547, 1972], ['X7_11S', 2098, 2224], ['X7_11S', -1563, -2733], ['X7_11S', -181, 1035]]) poi('shop', 'Магазин 24/7', door(n, x, y), '#ff6b6b', '🛒');
poi('shop', 'Магазин 24/7 · Сан-Фиерро', spot(-2443, 753), '#ff6b6b', '🛒');
for (const [x, y, n] of [[1940, -1772, 'Айдлвуд'], [1004, -937, 'Темпл'], [-1676, 413, 'Истер-Бэй'], [2114, 920, 'Лас-Вентурас'], [2202, 2474, 'Редсэндс'], [655, -565, 'Диллимор'], [-90, -1169, 'Флинт'], [-2408, 976, 'Джунипер'], [-1328, 2677, 'Тьерра-Робада'], [70, 1218, 'Форт-Карсон']]) poi('gas', 'Заправка · ' + n, spot(x, y, null, 16, 1.2), '#ffa94d', '⛽');
poi('dealer', 'Автосалон Grotti', spot(543, -1293), '#4dabf7', '🚗'); poi('dealer', 'Автосалон Wang Cars', spot(-1953, 294), '#4dabf7', '🚗'); poi('dealer', 'Автосалон · Лас-Вентурас', spot(2160, 1404), '#4dabf7', '🚗');
poi('school', 'Автошкола', spot(1226, -1828), '#74c0fc', 'A'); poi('school', 'Автошкола Сан-Фиерро', door('DRIVES', -2030, -121), '#74c0fc', 'A');
poi('hospital', 'Больница All Saints', spot(1177, -1323), '#ff8787', '✚'); poi('hospital', 'Больница округа', spot(2028, -1420), '#ff8787', '✚'); poi('hospital', 'Медцентр Сан-Фиерро', spot(-2654, 630), '#ff8787', '✚'); poi('hospital', 'Больница Лас-Вентурас', spot(1607, 1822), '#ff8787', '✚');
poi('park', 'Парк Глен', spot(1910, -1180), '#69db7c', '🌳');
const pd = poi('police', 'Полиция Лос-Сантоса', door('POLICE1', 1555, -1675), '#4c6ef5', '★'); poi('police', 'Полиция Сан-Фиерро', spot(-1605, 716), '#4c6ef5', '★'); poi('police', 'Полиция Лас-Вентурас', door('POLICE3', 2337, 2459), '#4c6ef5', '★');
const loader = poi('loader', 'Работа: Грузчик', spot(2760, -2456), '#ffa94d', '📦'), miner = poi('miner', 'Работа: Шахтёр', spot(817, 857), '#adb5bd', '⛏');
const taxi = poi('taxi', 'Работа: Таксист', spot(1754, -1903), '#ffd43b', '🚕'), courier = poi('courier', 'Работа: Доставщик', spot(2170, -2263), '#ff922b', '🚚');
const garbage = poi('garbage', 'Работа: Мусорщик', spot(2195, -1973), '#69db7c', '🗑'), bus = poi('bus', 'Работа: Водитель маршрутки', spot(1776, -1896), '#ffd43b', '🚌');
poi('gardener', 'Работа: Садовник', spot(1120, -1040), '#8ce99a', '🌿');
poi('gang_north', 'Грув-стрит · штаб «Северных»', spot(2520, -1679), '#40c057', 'С'); poi('gang_south', 'Глен-Парк · штаб «Южных»', spot(2000, -1114), '#be4bdb', 'Ю'); poi('gang_east', 'Эль-Корона · штаб «Восточных»', spot(1785, -2125), '#339af0', 'В');
poi('mafia', 'Особняк семьи · Малхолланд', door('MADDOGS', 1259, -785), '#868e96', '♠');
poi('camp', 'Лагерь бездомных', spot(2275, -1335), '#c0a070', '⛺');
poi('fbi', 'ФБР', door('ATRIUME', 1728, -1637), '#1c7ed6', 'F'); poi('gov', 'Правительство штата', spot(-2766, 375), '#fab005', 'П'); poi('news', 'СМИ · San News', spot(649, -1355), '#cc5de8', '📰');
poi('army', 'Армия · Зона 69', spot(96, 1920), '#82c91e', '🎖'); poi('fire', 'Пожарная часть Сан-Фиерро', spot(-2026, 84), '#fa5252', '🔥');
poi('casino', 'Казино «Четыре дракона»', door('TRICAS', 2019, 1007), '#ffd43b', '🎰'); poi('casino', 'Казино «Калигула»', door('MAFCAS', 2197, 1677), '#ffd43b', '🎰');
poi('gunshop', 'Ammu-Nation · Маркет', door('AMMUN1', 1368, -1279), '#e8590c', '🔫'); poi('gunshop', 'Ammu-Nation · Уиллоуфилд', door('AMMUN3', 2401, -1981), '#e8590c', '🔫'); poi('gunshop', 'Ammu-Nation · Сан-Фиерро', door('AMMUN1', -2626, 208), '#e8590c', '🔫'); poi('gunshop', 'Ammu-Nation · Лас-Вентурас', door('AMMUN2', 2160, 943), '#e8590c', '🔫');
const st = poi('station', 'Вокзал Юнити', spot(1743, -1862), '#fff', 'S'); const rent = poi('rent', 'Аренда скутеров', spot(1770, -1862), '#ffd43b', '🛵'); poi('porter', 'Работа: Носильщик', spot(1760, -1863), '#ffd43b', '🧳');
for (const [n, x, y] of [['Лос-Сантос', 2099, -1802.6], ['Сан-Фиерро', -1799, 940], ['Лас-Вентурас', 2090, 2214]]) poi('pizza', `Работа: Развозчик пиццы · ${n}`, spot(x, y), '#ff6b3d', '🍕');
poi('station', 'Вокзал Крэнберри', spot(-1973, 118), '#fff', 'S'); poi('station', 'Вокзал Йеллоу-Белл', spot(1433, 2620), '#fff', 'S');
for (const q of [...pois]) if (['shop', 'cityhall', 'hospital', 'station'].includes(q.type)) try { poi('atm', 'Банкомат', spot(q.x + 5, -q.z + 1, q.y, 9), '#3ddc84', '$'); } catch { /* тесно — без банкомата */ }

// ровная площадка для арены: 54×44 м без препятствий
function flat(x0, y0, x1, y1) { for (let x = x0; x <= x1; x += 6) for (let y = y0; y <= y1; y += 6) { const h = C.floor(x, -y, 60, 1); if (h == null) continue; let ok = true; for (let a = -28; a <= 28 && ok; a += 4) for (let b = -24; b <= 30 && ok; b += 4) { const f = C.floor(x + a, -y + b, h + 1, 1); ok = f != null && Math.abs(f - h) < 0.35 && !C.collide(x + a, -y + b, 1.6, f, 0.5, 2).hit; } if (ok) return { cx: x, cz: -y, y: r2(h) }; } return null; }
const A = flat(2640, -1880, 2800, -1640) || flat(1300, -2650, 2100, -2350) || flat(-1400, -200, -1100, 100); if (!A) throw new Error('Нет площадки для арены');
const arenaPoi = spot(A.cx, -(A.cz + 27), A.y + 0.5); poi('arena', 'Арена', arenaPoi, '#ff3045', '⚔');

// камера: угол двора полиции
const jail = { ...spot(1545, -1700, null, 25, 3.4, true) }; jail.exit = spot(pd.x - 6, -pd.z - 4, pd.y); poi('jail', 'КПЗ', { x: jail.x, y: jail.y, z: jail.z }, '#868e96', '⛓');

// дома: все убежища и жилые дома оригинала плюс Грув-стрит
const houses = [], H = (p, price, cls) => { if (houses.some((h) => Math.hypot(h.x - p.x, h.z - p.z) < 3)) return; houses.push({ id: houses.length, ...p, price, cls }); };
const zone = (x, z) => { let b = null, a = 1e12; for (const q of m.zones) if (x >= q.b[0] && x <= q.b[2] && z >= q.b[1] && z <= q.b[3]) { const s = (q.b[2] - q.b[0]) * (q.b[3] - q.b[1]); if (s < a) { a = s; b = q.k; } } return b; };
for (const [x, y, p] of [[2495, -1690, 65000], [2459, -1690, 52000], [2486, -1646, 48000], [2523, -1660, 45000], [2514, -1692, 50000], [2451, -1642, 42000], [2469, -1647, 43000], [2413, -1647, 40000], [2409, -1674, 39000], [2067, -1703, 47000], [2065, -1731, 44000], [2016, -1717, 41000], [2016, -1629, 41000], [1854, -1914, 38000], [1872, -1912, 38000], [2246, -1887, 36000], [2261, -1906, 36000], [2402, -1715, 40000], [2385, -1712, 40000], [2327, -1682, 39000]]) H(spot(x, y, null, 9, 0.45), p, 'Эконом · Гантон');
for (const [x, y, p] of [[1094, -806, 260000], [1111, -741, 240000], [1034, -812, 250000], [1016, -763, 245000], [977, -771, 235000], [1045, -642, 280000], [1094, -661, 275000], [835, -894, 210000], [827, -858, 215000], [300, -1154, 300000], [253, -1269, 290000], [219, -1250, 285000], [470, -1163, 265000], [552, -1200, 230000], [691, -1275, 225000]]) try { H(spot(x, y, null, 18, 0.5), p, 'Элитный · Вайнвуд'); } catch (e) { console.warn(e.message); }
for (const e of ext) { if (used.has(e) || !/^(SV|SFHS|LAHS|CARLS|BURHOUS|MOTEL|GANG$)/.test(e.name)) continue; let p; try { p = spot(e.out[0], -e.out[2], e.out[1] + 0.2, 6, 0.45); } catch (q) { console.warn(e.name, q.message); continue; } const mid = /M|B[0-9]|MD$/.test(e.name.slice(2)), z = zone(p.x, p.z); H(p, mid ? 95000 : 60000, mid ? 'Премиум' : 'Стандарт'); }

const rocks = []; for (let k = 0; k < 8; k++) { const t = k / 8 * 6.283; rocks.push(spot(miner.x + Math.cos(t) * 13, -miner.z + Math.sin(t) * 13, miner.y + 1, 8, 1)); }
const rel = (p, dx, dy) => spot(p.x + dx, -p.z + dy, p.y + 0.5, 10), S = (p) => ({ x: p.x, y: p.y, z: p.z, ry: 0 });
const data = {
  pois, houses, jail, arena: A, rocks, spawn: rel(st, 0, 4), loaderPick: rel(loader, 9, 6), loaderDrop: rel(loader, -12, 4), mineDrop: rel(miner, -4, 5), taxiSpawn: S(taxi), vanSpawn: S(courier), busSpawn: S(bus), garbageBase: S(garbage), garbageDrop: rel(garbage, 6, 2),
  spawns: [['🚉 Вокзал Лос-Сантоса', rel(st, 0, 4)], ['🏘 Грув-стрит', spot(2490, -1668, null, 14, 0.6, true)], ['🌉 Сан-Фиерро, вокзал Крэнберри', spot(-1973, 118)], ['🎰 Лас-Вентурас, Стрип', spot(2030, 1000)]],
};
fs.writeFileSync(path.join(root, 'www/js/gtasa-places.js'), '// Создано tools/gtasa/make-places.mjs — координаты объектов игры на карте GTA SA (x, высота y, z). Не править руками.\nexport const PLACES = ' + JSON.stringify(data) + ';\n');
console.log('точек', pois.length, 'домов', houses.length, 'арена', JSON.stringify(A), 'камера', JSON.stringify(jail));
