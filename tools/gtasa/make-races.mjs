// Трассы гонок и места для трюков из дорожной сети GTA SA → server/races.js и www/js/races.js
// node tools/gtasa/make-races.mjs --package <папка пакета>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Paths } from '../../www/js/gtasa-paths.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), pkg = process.argv[process.argv.indexOf('--package') + 1];
const b = fs.readFileSync(path.join(pkg, 'paths.bin')), P = new Paths(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
// опорные точки (x, z) — между ними дорогу находит тот же поиск, что и GPS; step — метров между воротами
const T = [
  ['ls', 'Кольцо Лос-Сантоса', 'Лос-Сантос', 120, [[1830, 1750], [1540, 1735], [1430, 1600], [1360, 1280], [1690, 1160], [1970, 1260], [2110, 1450], [1960, 1610], [1830, 1750]]],
  ['beach', 'Побережье Санта-Марии', 'Лос-Сантос', 130, [[1010, 1790], [640, 1740], [380, 1770], [160, 1560], [230, 1330], [620, 1500], [1010, 1790]]],
  ['hills', 'Холмы Вайнвуда', 'Лос-Сантос', 130, [[1210, 940], [1260, 740], [900, 780], [640, 960], [300, 1180], [260, 1330]]],
  ['sf', 'Холмы Сан-Фиерро', 'Сан-Фиерро', 110, [[-2010, -110], [-2010, -560], [-2260, -720], [-2600, -730], [-2700, -390], [-2390, -400], [-2250, 30], [-2010, -110]]],
  ['strip', 'Огни Лас-Вентураса', 'Лас-Вентурас', 150, [[2050, -850], [2050, -1500], [2050, -2200], [2340, -2420], [2560, -2010], [2430, -1370], [2340, -980], [2050, -850]]],
  ['road', 'Шоссе: Лос-Сантос — Лас-Вентурас', 'Дальняя гонка', 260, [[1620, 1060], [1690, 400], [1810, -300], [1810, -830], [2050, -850]]],
];
const R = (v) => Math.round(v * 10) / 10, races = [];
for (const [id, name, city, step, A] of T) {
  const line = []; for (let i = 0; i + 1 < A.length; i++) { const r = P.route(...A[i], ...A[i + 1]).slice(1, -1); if (r.length < 2) throw new Error(`${id}: нет дороги к точке ${i + 1}`); for (const q of r) if (!line.length || Math.hypot(q[0] - line.at(-1)[0], q[1] - line.at(-1)[1]) > 0.5) line.push(q); }
  // тупиковые заезды: дорога к опорной точке и обратно по той же улице
  for (let i = 0; i < line.length; i++) for (let j = line.length - 1; j > i; j--) { if (Math.hypot(line[j][0] - line[i][0], line[j][1] - line[i][1]) > 12) continue; let d = 0; for (let k = i + 1; k <= j; k++) d += Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]); if (d < 900 && d > 1) { line.splice(i + 1, j - i); break; } }
  const turn = line.filter((q, i) => { const a = line[i - 1], c = line[i + 1]; if (!a || !c) return false; const u = [q[0] - a[0], q[1] - a[1]], w = [c[0] - q[0], c[1] - q[1]]; return (u[0] * w[0] + u[1] * w[1]) / Math.hypot(...u) / Math.hypot(...w) < -0.6; }); if (turn.length) console.log('  развороты:', turn.map((q) => q.map(Math.round).join(' ')).join('; '));
  let len = 0, need = step; const cp = [line[0]]; for (let i = 1; i < line.length; i++) { const d = Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); len += d; need -= d; if (need <= 0 && i < line.length - 1) { cp.push(line[i]); need = step; } }
  if (need < step - 45) cp.push(line.at(-1)); else cp[cp.length - 1] = line.at(-1);
  const y = ([x, z]) => P.y(P.nearest(x, z)), n = Math.round(len), g = Math.round(len / (id === 'road' ? 29 : id === 'sf' ? 17 : 19));
  races.push({ id, name, city, len: n, gold: g, silver: Math.round(g * 1.25), bronze: Math.round(g * 1.65), ry: R(Math.atan2(line[1][0] - line[0][0], line[1][1] - line[0][1])), cp: cp.map((q) => [R(q[0]), R(y(q)), R(q[1])]) });
  console.log(id, n + ' м', cp.length + ' ворот', g + ' с');
}
// перегибы дороги: машина на скорости отрывается от земли там, где подъём резко сменяется спуском
// проверено в игре на Султане (108 и 150 км/ч): здесь машина летит от 20 метров. 1 — разгон с обратной стороны перегиба
const GOOD = { '2688.8 1047.8': 1, '1852.9 1544.1': 1, '924.8 836.5': 1, '1636.9 864.3': 1, '468 1587.6': 1, '2107.3 -98.2': 0, '1699.5 -350.9': 0, '-2166.7 -1187.6': 0, '-2160.2 -731.1': 1, '-2526.6 -1018.2': 1, '-1688.6 -1186.6': 1, '-2486 -708.2': 1, '-1507 992.8': 1, '-1788.1 2087.1': 1, '-2346.5 2201.1': 1, '-2578 2648.1': 0 };
const crest = []; for (let i = 0; i < P.n; i++) { if (!P.car(i) || P.f[i] & 2 || P.y(i) > 700) continue; const l = P.links(i).filter((k) => P.car(P.to[k])); if (l.length !== 2) continue;
  const s = l.map((k) => { const j = P.to[k], d = Math.hypot(P.x(j) - P.x(i), P.z(j) - P.z(i)); return [(P.y(j) - P.y(i)) / d, d, P.x(j) - P.x(i), P.z(j) - P.z(i)]; }); if (s[0][1] < 8 || s[1][1] < 8) continue;
  const dot = -(s[0][2] * s[1][2] + s[0][3] * s[1][3]) / s[0][1] / s[1][1]; if (dot < 0.95) continue; const k = -(s[0][0] + s[1][0]); if (k > 0.05) crest.push([k, i, s]); }
crest.sort((a, b) => b[0] - a[0]); const spots = [], REG = [['ls', 7, (x, z) => x > 50 && z > 600], ['lv', 5, (x, z) => x > 850 && z < -600], ['sf', 6, (x, z) => x < -1300 && z < 600 && z > -1500], ['land', 8, () => true]], left = new Map(REG.map((r) => [r[0], r[1]]));
for (const [k, i, s] of crest) { const x = P.x(i), z = P.z(i), g = REG.find((r) => r[2](x, z))[0]; if (!left.get(g) || spots.some((q) => Math.hypot(q.x - x, q.z - z) < 260)) continue; left.set(g, left.get(g) - 1); const up = s[0][0] < s[1][0] ? s[0] : s[1]; spots.push({ g, x: R(x), y: R(P.y(i)), z: R(z), k: Math.round(k * 100) / 100, ry: R(Math.atan2(-up[2], -up[3])) }); }
const jumps = Object.entries(GOOD).map(([k, back]) => { const q = spots.find((o) => o.x + ' ' + o.z === k); if (!q) throw new Error('нет перегиба ' + k); return [q.x, q.y, q.z, R(Math.atan2(Math.sin(q.ry + back * Math.PI), Math.cos(q.ry + back * Math.PI)))]; });
console.log(jumps.length + ' трамплинов из ' + spots.length + ' перегибов');
// куда сдавать угнанную машину: [название, x, z] — ставим на ближайшую дорогу
const D = [['Доки Лос-Сантоса', 2500, 2230], ['Гаражи в Айдлвуде', 1990, 1620], ['Стоянка у пляжа', 830, 1760], ['Доки Сан-Фиерро', -1720, 60], ['Гаражи в Дохерти', -2080, 150], ['Берег Оушен-Флэтс', -2660, -40], ['Старый стрип', 2180, -2150], ['Склады Лас-Вентураса', 1640, -1180], ['Стоянка у Рокшор', 2480, -760]]
  .map(([n, x, z]) => { const i = P.nearest(x, z); return [n, R(P.x(i)), R(P.y(i)), R(P.z(i))]; });
console.log(D.map((d) => d.join(' ')).join('\n'));
const out = `// Создано tools/gtasa/make-races.mjs. Этот файл лежит и в server/, и в www/js/.\n// cp — ворота трассы [x, высота, z], первые ворота — старт; gold, silver, bronze — время в секундах\nexport const RACES = [\n${races.map((r) => '  ' + JSON.stringify(r)).join(',\n')},\n];\n// перегибы дороги, где машина взлетает: x, высота, z и направление разгона\nexport const SPOTS = ${JSON.stringify(jumps)};\n// где ждёт покупатель угнанной машины\nexport const DROPS = ${JSON.stringify(D)};\n`;
for (const f of ['server/races.js', 'www/js/races.js']) fs.writeFileSync(path.join(root, f), out);
