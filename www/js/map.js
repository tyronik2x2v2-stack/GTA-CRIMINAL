// Миникарта и большая карта: предрендер статичного слоя, территории банд, GPS-маршрут по дорогам.
// Статичный слой (земля, кварталы, дороги, здания, вода) рисуется один раз во внеэкранный canvas;
// каждый кадр — только blit + динамика (метки, игроки, маршрут, территории).
import { G, clamp, lerp } from './state.js';
import { N, CELL, ROAD, HALF, roadLine, blockCenter } from './world.js';
import { ZONES, ZONE_BY_ID, GANGS, countZones } from './zones.js';
import { terr, zoneColor, gangName } from './territory.js';
import { input } from './input.js';
import { notify } from './ui.js';

const $ = (id) => document.getElementById(id);
const SA = () => !!G.world?.gta;       // карта GTA SA: 6000×6000 м, фон — радар из пакета
const ext = () => (SA() ? 3000 : HALF + 110); // половина размера статичной карты в метрах
const EXT = HALF + 110;
const TAU = Math.PI * 2;

// ---------- Палитра ----------
const C = {
  bg: '#1d2721', forest: '#1f3a27', city: '#2b3038',
  lot: '#3a404a', lotGreen: '#32503a', park: '#2f6a3c', parkTree: '#3e8a4c', lotInd: '#463f37', lotDirt: '#5a4a36',
  bld: '#5c6572', bldTop: '#717b89', bldShadow: 'rgba(0,0,0,0.38)',
  roadCase: '#12151a', road: '#7d8691', roadMajor: '#c4cad2', roadLine: 'rgba(255,255,255,0.35)',
  water: '#1e5d8c', waterEdge: '#3a8cc6',
  route: '#b197fc', routeCase: '#2b1a5c',
};
const GREEN = new Set(['park', 'park2', 'garden']);
const LAWN = new Set(['residential', 'villa', 'mafia']);
const IND = new Set(['industrial', 'warehouse', 'busdepot', 'garbage', 'army', 'delivery', 'taxi']);
const DIRT = new Set(['mine', 'camp', 'gang_north', 'gang_south', 'gang_east']);

// категории меток (легенда большой карты)
export const POI_CATS = [
  { id: 'gov', name: 'Госструктуры', types: ['cityhall', 'gov', 'police', 'fbi', 'army', 'fire', 'hospital', 'jail', 'news'] },
  { id: 'jobs', name: 'Работы', types: ['porter', 'pizza', 'loader', 'miner', 'taxi', 'courier', 'garbage', 'bus', 'gardener', 'rent', 'school'] },
  { id: 'gangs', name: 'Банды', types: ['gang_north', 'gang_south', 'gang_east', 'mafia', 'camp'] },
  { id: 'shops', name: 'Магазины и услуги', types: ['shop', 'gas', 'bank', 'dealer', 'tuning', 'station', 'atm'] },
  { id: 'fun', name: 'Отдых', types: ['park', 'casino', 'arena', 'race', 'stunt'] },
];
const catOf = (t) => POI_CATS.find((c) => c.types.includes(t))?.id || 'shops';
const SET_KEY = 'vx_map_opts';
const opts = (() => { try { return { zones: true, cats: { gov: true, jobs: true, gangs: true, shops: true, fun: true }, ...JSON.parse(localStorage.getItem(SET_KEY) || '{}') }; } catch { return { zones: true, cats: { gov: true, jobs: true, gangs: true, shops: true, fun: true } }; } })();
const saveOpts = () => { try { localStorage.setItem(SET_KEY, JSON.stringify(opts)); } catch { /* */ } };

// ---------- Вода (её может добавить мир: читаем осторожно) ----------
function waterShapes(w) {
  const src = w.water || w.waterAreas || w.waters || null;
  const list = Array.isArray(src) ? src : src && typeof src === 'object' ? (Array.isArray(src.areas) ? src.areas : [src]) : [];
  const out = [];
  for (const a of list) {
    if (!a || typeof a !== 'object') continue;
    const pts = a.pts || a.points || a.poly;
    if (Array.isArray(pts) && pts.length > 2) { out.push({ poly: pts.map((p) => (Array.isArray(p) ? p : [p.x, p.z])) }); continue; }
    if ([a.minX, a.minZ, a.maxX, a.maxZ].every(Number.isFinite)) { out.push({ rect: [a.minX, a.minZ, a.maxX - a.minX, a.maxZ - a.minZ] }); continue; }
    const r = a.r ?? a.radius;
    if (Number.isFinite(a.x) && Number.isFinite(a.z) && Number.isFinite(r)) { out.push({ circle: [a.x, a.z, r] }); continue; }
    const ww = a.w ?? a.width, dd = a.d ?? a.depth ?? a.h;
    if (Number.isFinite(a.x) && Number.isFinite(a.z) && Number.isFinite(ww) && Number.isFinite(dd)) out.push({ rect: [a.x - ww / 2, a.z - dd / 2, ww, dd] });
  }
  return out;
}

// ---------- Отрисовка базового слоя в мировых координатах ----------
// g уже с трансформацией «метры → пиксели»; px — сколько метров в одном пикселе (для тонких линий)
function paintBase(g, w, px, view = null, detail = false) {
  const vis = (x0, z0, x1, z1) => !view || (x1 >= view[0] && x0 <= view[2] && z1 >= view[1] && z0 <= view[3]);
  g.fillStyle = C.bg; g.fillRect(-EXT - 2000, -EXT - 2000, (EXT + 2000) * 2, (EXT + 2000) * 2);
  // лес вокруг города
  g.fillStyle = C.forest;
  for (const [x, z] of w.trees || []) {
    if (Math.abs(x) < HALF + 8 && Math.abs(z) < HALF + 8) continue;
    if (!vis(x - 6, z - 6, x + 6, z + 6)) continue;
    g.beginPath(); g.arc(x, z, 6, 0, TAU); g.fill();
  }
  // вода
  for (const s of waterShapes(w)) {
    g.fillStyle = C.water; g.strokeStyle = C.waterEdge; g.lineWidth = Math.max(1.5, px * 1.5);
    g.beginPath();
    if (s.rect) g.rect(...s.rect);
    else if (s.circle) g.arc(s.circle[0], s.circle[1], s.circle[2], 0, TAU);
    else { g.moveTo(s.poly[0][0], s.poly[0][1]); for (const p of s.poly.slice(1)) g.lineTo(p[0], p[1]); g.closePath(); }
    g.fill(); g.stroke();
  }
  // город
  g.fillStyle = C.city; g.fillRect(-HALF - 9, -HALF - 9, HALF * 2 + 18, HALF * 2 + 18);
  const L = CELL - ROAD;
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const cx = blockCenter(i), cz = blockCenter(j);
    if (!vis(cx - L / 2, cz - L / 2, cx + L / 2, cz + L / 2)) continue;
    const d = w.district(i, j);
    g.fillStyle = GREEN.has(d) ? C.park : LAWN.has(d) ? C.lotGreen : IND.has(d) ? C.lotInd : DIRT.has(d) ? C.lotDirt : C.lot;
    g.fillRect(cx - L / 2, cz - L / 2, L, L);
  }
  // деревья в парках и дворах
  g.fillStyle = C.parkTree;
  for (const [x, z] of w.trees || []) {
    if (Math.abs(x) >= HALF || Math.abs(z) >= HALF || !vis(x - 3, z - 3, x + 3, z + 3)) continue;
    g.beginPath(); g.arc(x, z, 2.6, 0, TAU); g.fill();
  }
  // здания: тень, корпус, светлая кромка
  const blds = (w.colliders || []).filter((c) => c.tag === 'bld' && c.maxX - c.minX > 1.2 && c.maxZ - c.minZ > 1.2 && vis(c.minX, c.minZ, c.maxX + 2, c.maxZ + 2));
  g.fillStyle = C.bldShadow;
  for (const c of blds) g.fillRect(c.minX + 1.6, c.minZ + 1.6, c.maxX - c.minX, c.maxZ - c.minZ);
  g.fillStyle = C.bld;
  for (const c of blds) g.fillRect(c.minX, c.minZ, c.maxX - c.minX, c.maxZ - c.minZ);
  g.fillStyle = C.bldTop;
  const e = Math.max(0.8, px * 0.8);
  for (const c of blds) { g.fillRect(c.minX, c.minZ, c.maxX - c.minX, e); g.fillRect(c.minX, c.minZ, e, c.maxZ - c.minZ); }
  // дороги: обводка → полотно (главные проспекты светлее) → разметка
  const a = -HALF - ROAD / 2, len = HALF * 2 + ROAD;
  const major = (i) => i % 4 === 0;
  g.fillStyle = C.roadCase;
  const cs = Math.max(1.2, px * 1.6);
  for (let i = 0; i <= N; i++) { g.fillRect(roadLine(i) - ROAD / 2 - cs, a - cs, ROAD + cs * 2, len + cs * 2); g.fillRect(a - cs, roadLine(i) - ROAD / 2 - cs, len + cs * 2, ROAD + cs * 2); }
  for (const pass of [0, 1]) {
    for (let i = 0; i <= N; i++) {
      if (major(i) !== !!pass) continue;
      g.fillStyle = pass ? C.roadMajor : C.road;
      const wd = pass ? ROAD : ROAD - 2;
      g.fillRect(roadLine(i) - wd / 2, a + 1, wd, len - 2);
      g.fillRect(a + 1, roadLine(i) - wd / 2, len - 2, wd);
    }
  }
  if (detail) {
    g.strokeStyle = C.roadLine; g.lineWidth = Math.max(0.35, px * 0.8);
    g.setLineDash([4, 5]);
    g.beginPath();
    for (let i = 0; i <= N; i++) { g.moveTo(roadLine(i), a); g.lineTo(roadLine(i), a + len); g.moveTo(a, roadLine(i)); g.lineTo(a + len, roadLine(i)); }
    g.stroke(); g.setLineDash([]);
  }
}

// ---------- Карта GTA SA ----------
let radar = null;
function loadRadar() { if (!radar) { radar = new Image(); radar.onload = () => { staticCv = null; }; radar.src = G.world.map.base + 'radar.png'; } return radar.complete && radar.naturalWidth > 0; }
// дороги из графа поверх радара: при приближении он размыт
function paintRoads(g, k, view) {
  const P = G.world.paths, x = (view[0] + view[2]) / 2, z = (view[1] + view[3]) / 2, R = Math.max(view[2] - view[0], view[3] - view[1]) / 2 + 60, by = new Map();
  for (const i of P.around(x, z, R)) {
    if (!P.car(i)) continue;
    for (let q = P.s[i]; q < P.s[i + 1]; q++) { const j = P.to[q]; if (!P.car(j) || P.f[j] & 2 || (j < i && P.lane[q] >> 3)) continue; const L = P.lane[q], w = Math.max(1, (L & 7) + (L >> 3)) * 4.6 + (L >> 3 && L & 7 ? P.p[i * 4 + 3] : 0) + 1; const key = Math.round(w); let a = by.get(key); if (!a) by.set(key, a = new Path2D()); a.moveTo(P.x(i), P.z(i)); a.lineTo(P.x(j), P.z(j)); }
  }
  g.lineCap = 'round';
  g.strokeStyle = 'rgba(20,24,30,0.75)'; for (const [w, a] of by) { g.lineWidth = w + 3 / k; g.stroke(a); }
  for (const [w, a] of by) { g.strokeStyle = w > 18 ? '#c9ced6' : '#9aa2ad'; g.lineWidth = w; g.stroke(a); }
}
function saRoute(sx, sz, tx, tz) { const p = G.player, w = G.world, th = w.hint(tx, tz, 12)?.y ?? null; return w.paths.route(sx, sz, tx, tz, Math.hypot(p.x - sx, p.z - sz) < 5 && p.y > -200 ? p.y : null, th); }

let staticCv = null, staticScale = 1, staticFor = null;
function getStatic() {
  const w = G.world;
  if (staticCv && staticFor === w) return staticCv;
  if (w.gta) {
    const c = document.createElement('canvas'), S = c.width = c.height = 1536, g = c.getContext('2d'); staticScale = S / 6000;
    g.fillStyle = '#55719b'; g.fillRect(0, 0, S, S);
    if (loadRadar()) g.drawImage(radar, 0, 0, S, S);
    staticCv = c; staticFor = w; return c;
  }
  const S = 2048;
  staticScale = S / (EXT * 2);
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  g.setTransform(staticScale, 0, 0, staticScale, EXT * staticScale, EXT * staticScale);
  paintBase(g, w, 1 / staticScale, null, false);
  staticCv = c; staticFor = w;
  return c;
}
// blit статичного слоя: участок [x0..x1]×[z0..z1] в текущие мировые координаты g
function blitStatic(g, x0, z0, x1, z1) {
  const c = getStatic(), s = staticScale, EXT = ext();
  x0 = Math.max(x0, -EXT); z0 = Math.max(z0, -EXT); x1 = Math.min(x1, EXT); z1 = Math.min(z1, EXT);
  if (x1 <= x0 || z1 <= z0) return;
  g.drawImage(c, (x0 + EXT) * s, (z0 + EXT) * s, (x1 - x0) * s, (z1 - z0) * s, x0, z0, x1 - x0, z1 - z0);
}

// ---------- GPS: маршрут по сетке дорог (Дейкстра с штрафом за повороты) ----------
const NN = N + 1;
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const TURN = 40;
function project(x, z) {
  const cx = clamp(x, -HALF, HALF), cz = clamp(z, -HALF, HALF);
  const vi = clamp(Math.round((cx + HALF) / CELL), 0, N), hj = clamp(Math.round((cz + HALF) / CELL), 0, N);
  const dv = Math.abs(x - roadLine(vi)) + Math.max(0, Math.abs(z) - HALF);
  const dh = Math.abs(z - roadLine(hj)) + Math.max(0, Math.abs(x) - HALF);
  if (dv <= dh) {
    const j0 = clamp(Math.floor((cz + HALF) / CELL), 0, N - 1);
    return { x: roadLine(vi), z: cz, a: [vi, j0], b: [vi, j0 + 1], seg: 'v' + vi + ':' + j0 };
  }
  const i0 = clamp(Math.floor((cx + HALF) / CELL), 0, N - 1);
  return { x: cx, z: roadLine(hj), a: [i0, hj], b: [i0 + 1, hj], seg: 'h' + hj + ':' + i0 };
}
const dirBetween = (fx, fz, tx, tz) => (Math.abs(tx - fx) > Math.abs(tz - fz) ? (tx > fx ? 0 : 1) : (tz > fz ? 2 : 3));

export function computeRoute(sx, sz, tx, tz) {
  if (SA()) return saRoute(sx, sz, tx, tz);
  const S = project(sx, sz), T = project(tx, tz);
  if (S.seg === T.seg) return [[sx, sz], [S.x, S.z], [T.x, T.z], [tx, tz]];
  const K = NN * NN * 4;
  const dist = new Float64Array(K).fill(Infinity), prev = new Int32Array(K).fill(-1);
  const heap = [];
  const push = (k, d) => { heap.push([d, k]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  const key = (i, j, d) => ((i * NN + j) << 2) | d;
  for (const nd of [S.a, S.b]) {
    const nx = roadLine(nd[0]), nz = roadLine(nd[1]);
    const k = key(nd[0], nd[1], dirBetween(S.x, S.z, nx, nz));
    const d = Math.hypot(nx - S.x, nz - S.z);
    if (d < dist[k]) { dist[k] = d; push(k, d); }
  }
  while (heap.length) {
    const [d, k] = pop();
    if (d > dist[k]) continue;
    const dir = k & 3, node = k >> 2, i = Math.floor(node / NN), j = node % NN;
    for (let nd = 0; nd < 4; nd++) {
      const ni = i + DIRS[nd][0], nj = j + DIRS[nd][1];
      if (ni < 0 || nj < 0 || ni > N || nj > N) continue;
      const nk = key(ni, nj, nd), c = d + CELL + (nd !== dir ? TURN : 0);
      if (c < dist[nk]) { dist[nk] = c; prev[nk] = k; push(nk, c); }
    }
  }
  let best = Infinity, bk = -1;
  for (const nd of [T.a, T.b]) {
    const nx = roadLine(nd[0]), nz = roadLine(nd[1]);
    const fin = dirBetween(nx, nz, T.x, T.z);
    for (let dir = 0; dir < 4; dir++) {
      const k = key(nd[0], nd[1], dir);
      const c = dist[k] + Math.hypot(T.x - nx, T.z - nz) + (dir !== fin ? TURN : 0);
      if (c < best) { best = c; bk = k; }
    }
  }
  const pts = [];
  for (let k = bk; k >= 0; k = prev[k]) { const node = k >> 2; pts.push([roadLine(Math.floor(node / NN)), roadLine(node % NN)]); }
  pts.reverse();
  return [[sx, sz], [S.x, S.z], ...pts, [T.x, T.z], [tx, tz]];
}

// кэш маршрута к текущей цели
const route = { pts: null, tx: NaN, tz: NaN, px: NaN, pz: NaN, t: 0, len: 0 };
export const gpsTarget = () => G.job?.target || G.fun?.target || G.waypoint || null;
function updateRoute() {
  const t = gpsTarget(), pl = G.player;
  if (!t || !pl) { route.pts = null; return null; }
  const now = performance.now();
  const moved = Math.hypot(pl.x - route.px, pl.z - route.pz);
  if (SA()) { // длинный маршрут считаем один раз и пересчитываем, только если игрок с него съехал
    const same = t.x === route.tx && t.z === route.tz && route.pts;
    if (same) { let bi = 0, bd = 1e9; for (let i = 0; i < Math.min(route.pts.length - 1, 30); i++) { const [ax, az] = route.pts[i], [bx, bz] = route.pts[i + 1], dx = bx - ax, dz = bz - az, u = clamp(((pl.x - ax) * dx + (pl.z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1), d = Math.hypot(ax + dx * u - pl.x, az + dz * u - pl.z); if (d < bd - 0.5) { bd = d; bi = i; } } if (bi > 0) route.pts.splice(1, bi); route.off = bd > 35; }
    if (!same || (route.off && now - route.t > 1500)) { route.pts = saRoute(pl.x, pl.z, t.x, t.z); route.t = now; }
    route.tx = t.x; route.tz = t.z;
  } else
  if (t.x !== route.tx || t.z !== route.tz || (moved > 6 && now - route.t > 250) || now - route.t > 3000) {
    route.pts = computeRoute(pl.x, pl.z, t.x, t.z);
    route.tx = t.x; route.tz = t.z; route.px = pl.x; route.pz = pl.z; route.t = now;
    route.pts = simplify(route.pts);
  }
  // начало маршрута — всегда текущая позиция
  route.pts[0] = [pl.x, pl.z];
  let len = 0;
  for (let i = 1; i < route.pts.length; i++) len += Math.hypot(route.pts[i][0] - route.pts[i - 1][0], route.pts[i][1] - route.pts[i - 1][1]);
  route.len = len;
  return route.pts;
}
// убираем лишние точки на прямых участках
function simplify(p) {
  const out = [p[0]];
  for (let i = 1; i < p.length - 1; i++) {
    const a = out[out.length - 1], b = p[i], c = p[i + 1];
    const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cross) > 1e-3 && Math.hypot(b[0] - a[0], b[1] - a[1]) > 0.5) out.push(b);
  }
  out.push(p[p.length - 1]);
  return out;
}
export const fmtDist = (m) => (m >= 1000 ? (m / 1000).toFixed(1).replace('.', ',') + ' км' : Math.round(m / 10) * 10 + ' м');

function strokeRoute(g, pts, wPx, k) {
  if (!pts) return;
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.setLineDash([]); g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
  for (const p of pts.slice(1)) g.lineTo(p[0], p[1]);
  g.strokeStyle = C.routeCase; g.lineWidth = (wPx + 3) / k; g.stroke();
  g.strokeStyle = G.job?.target ? '#ffd43b' : C.route; g.lineWidth = wPx / k; g.stroke();
}

// ---------- Территории ----------
function paintZones(g, k, view, big) {
  const t = performance.now() / 1000;
  for (const zn of ZONES) {
    if (view && (zn.x1 < view[0] || zn.x0 > view[2] || zn.z1 < view[1] || zn.z0 > view[3])) continue;
    const own = terr.owners[zn.id], war = terr.wars.get(zn.id);
    if (!own && !war) {
      if (big) { g.strokeStyle = 'rgba(255,255,255,0.10)'; g.lineWidth = 1 / k; g.strokeRect(zn.x0 + 1 / k, zn.z0 + 1 / k, zn.x1 - zn.x0 - 2 / k, zn.z1 - zn.z0 - 2 / k); }
      continue;
    }
    let col = zoneColor(own), alpha = big ? 0.34 : 0.26;
    if (war) {
      const ph = (Math.sin(t * 6) + 1) / 2;
      col = ph > 0.5 ? zoneColor(war.att) : own ? zoneColor(own) : '#ced4da';
      alpha = 0.22 + ph * 0.3;
    }
    g.globalAlpha = alpha; g.fillStyle = col;
    g.fillRect(zn.x0, zn.z0, zn.x1 - zn.x0, zn.z1 - zn.z0);
    g.globalAlpha = war ? 1 : 0.85; g.strokeStyle = col; g.lineWidth = (big ? 2 : 1.6) / k;
    const ins = (big ? 1.5 : 1) / k;
    g.strokeRect(zn.x0 + ins, zn.z0 + ins, zn.x1 - zn.x0 - ins * 2, zn.z1 - zn.z0 - ins * 2);
    g.globalAlpha = 1;
  }
}

// ---------- Значки ----------
function badge(g, x, y, r, color, icon, ring = '#ffffff') {
  g.fillStyle = 'rgba(0,0,0,0.35)';
  g.beginPath(); g.arc(x, y + r * 0.18, r + r * 0.12, 0, TAU); g.fill();
  g.fillStyle = color;
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
  g.lineWidth = Math.max(1, r * 0.16); g.strokeStyle = ring; g.stroke();
  const emoji = /\p{Extended_Pictographic}/u.test(icon);
  g.font = `${emoji ? '' : '900 '}${Math.round(r * (emoji ? 1.05 : 1.15))}px Arial, sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = dark(color) ? '#fff' : '#1a1d22';
  g.fillText(icon, x, y + r * 0.08);
}
const dark = (hex) => { const n = parseInt(String(hex).slice(1, 7).padEnd(6, '0'), 16); return ((n >> 16) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11) < 150; };

function arrow(g, x, y, ang, s, fill = '#ffffff') {
  g.save(); g.translate(x, y); g.rotate(ang);
  g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.72, s * 0.78); g.lineTo(0, s * 0.38); g.lineTo(-s * 0.72, s * 0.78); g.closePath();
  g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = s * 0.5;
  g.fillStyle = fill; g.fill(); g.shadowBlur = 0;
  g.lineWidth = Math.max(1, s * 0.16); g.strokeStyle = '#11151b'; g.stroke();
  g.restore();
}

function gift(g, x, y, s, tree) {
  g.lineWidth = Math.max(1, s * 0.25); g.strokeStyle = '#fff'; g.fillStyle = tree ? '#1f9d55' : '#e03131';
  if (tree) { g.beginPath(); g.moveTo(x, y - s * 1.7); g.lineTo(x + s * 1.2, y + s); g.lineTo(x - s * 1.2, y + s); g.closePath(); g.fill(); g.stroke(); return; }
  g.fillRect(x - s, y - s, s * 2, s * 2); g.strokeRect(x - s, y - s, s * 2, s * 2); g.fillStyle = '#ffd43b'; g.fillRect(x - s * 0.25, y - s, s * 0.5, s * 2); g.fillRect(x - s, y - s * 0.25, s * 2, s * 0.5);
}

function pin(g, x, y, s, color) {
  g.save(); g.translate(x, y);
  g.beginPath(); g.moveTo(0, 0);
  g.bezierCurveTo(-s * 0.2, -s * 0.5, -s * 0.75, -s * 0.85, -s * 0.75, -s * 1.35);
  g.arc(0, -s * 1.35, s * 0.75, Math.PI, 0);
  g.bezierCurveTo(s * 0.75, -s * 0.85, s * 0.2, -s * 0.5, 0, 0);
  g.shadowColor = 'rgba(0,0,0,0.55)'; g.shadowBlur = s * 0.4;
  g.fillStyle = color; g.fill(); g.shadowBlur = 0;
  g.lineWidth = Math.max(1, s * 0.12); g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(0, -s * 1.35, s * 0.28, 0, TAU); g.fill();
  g.restore();
}

// ================= Миникарта =================
const mm = { g: null, cv: null, css: 0, dpr: 1, zoom: 100, checkT: 0 };
export function drawMinimap() {
  const c = $('minimap');
  const w = G.world, pl = G.player;
  if (!c || !w || !pl) return;
  const now = performance.now();
  if (!mm.g || now - mm.checkT > 1000) {
    mm.checkT = now;
    const css = Math.round(c.clientWidth || 132), dpr = Math.min(2, window.devicePixelRatio || 1);
    if (css !== mm.css || dpr !== mm.dpr || !mm.g) { mm.css = css; mm.dpr = dpr; c.width = c.height = Math.max(64, Math.round(css * dpr)); mm.g = c.getContext('2d'); }
  }
  const g = mm.g, W = c.width, R = W / 2, dpr = mm.dpr;
  const ringW = Math.max(3, W * 0.035), Ri = R - ringW;
  // масштаб: пешком ~ 90 м до края, на скорости карта отдаляется до ~260 м
  const v = pl.vehicle, spd = v ? Math.abs(v.speed) : 0;
  const want = G.interior ? 24 : v ? lerp(140, 260, clamp(spd / 28, 0, 1)) : 90;
  mm.zoom += (want - mm.zoom) * 0.08;
  const k = Ri / mm.zoom;                       // пикселей на метр
  const rot = pl.camYaw;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const toScreen = (x, z) => { const dx = (x - pl.x) * k, dz = (z - pl.z) * k; return [R + dx * cs - dz * sn, R + dx * sn + dz * cs]; };

  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, W, W);
  g.save();
  g.beginPath(); g.arc(R, R, Ri, 0, TAU); g.clip();
  // мир
  g.translate(R, R); g.rotate(rot); g.scale(k, k); g.translate(-pl.x, -pl.z);
  // внутри здания — план комнаты и название вместо карты города
  if (G.interior && G.interiors) {
    G.interiors.paintMini(g, k);
    g.setTransform(1, 0, 0, 1, 0, 0);
    arrow(g, R, R, rot - pl.ry + Math.PI, 9 * dpr);
    g.restore();
    g.lineWidth = ringW; g.strokeStyle = 'rgba(12,14,20,0.92)';
    g.beginPath(); g.arc(R, R, R - ringW / 2, 0, TAU); g.stroke();
    g.lineWidth = Math.max(2, ringW * 0.45); g.strokeStyle = '#ff3045'; g.globalAlpha = 0.8;
    g.beginPath(); g.arc(R, R, R - ringW / 2, 0, TAU); g.stroke(); g.globalAlpha = 1;
    const txt = G.interior.name || 'Здание';
    g.font = `800 ${Math.round(9 * dpr)}px Arial, sans-serif`;
    const tw = Math.min(W - ringW * 2, g.measureText(txt).width + 12 * dpr), th = 15 * dpr, y = W - ringW - th - 6 * dpr;
    g.fillStyle = 'rgba(10,12,18,0.85)';
    roundRect(g, R - tw / 2, y, tw, th, th / 2); g.fill();
    g.fillStyle = '#ffd43b'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(txt, R, y + th / 2 + 0.5, tw - 8 * dpr);
    return;
  }
  const span = mm.zoom * 1.45;
  const view = [pl.x - span, pl.z - span, pl.x + span, pl.z + span];
  g.fillStyle = SA() ? '#55719b' : C.bg; g.fillRect(view[0], view[1], span * 2, span * 2);
  blitStatic(g, view[0], view[1], view[2], view[3]);
  if (SA()) paintRoads(g, k, view);
  paintZones(g, k, view, false);
  strokeRoute(g, updateRoute(), 4.5 * dpr, k);
  g.setTransform(1, 0, 0, 1, 0, 0);
  // лёгкая виньетка к краю
  const vg = g.createRadialGradient(R, R, Ri * 0.55, R, R, Ri);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  g.fillStyle = vg; g.fillRect(0, 0, W, W);
  // конус обзора (камера всегда смотрит вверх)
  const cone = g.createRadialGradient(R, R, 0, R, R, Ri * 0.75);
  cone.addColorStop(0, 'rgba(255,255,255,0.22)'); cone.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = cone; g.beginPath(); g.moveTo(R, R); g.arc(R, R, Ri * 0.75, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55); g.closePath(); g.fill();

  const inside = (sx, sy, m = 8) => Math.hypot(sx - R, sy - R) < Ri - m * dpr;
  // метки
  const br = 7 * dpr;
  for (const p of w.pois) {
    if (p.type === 'atm') continue;
    const [sx, sy] = toScreen(p.x, p.z);
    if (!inside(sx, sy, 6)) continue;
    badge(g, sx, sy, br, p.color, p.icon);
  }
  if (G.profile?.house != null && w.houses?.[G.profile.house]) {
    const h = w.houses[G.profile.house], [sx, sy] = toScreen(h.x, h.z);
    if (inside(sx, sy, 6)) badge(g, sx, sy, br, '#51cf66', '⌂');
  }
  for (const q of G.holiday?.marks() || []) { const [sx, sy] = toScreen(q[0], q[1]); if (inside(sx, sy, 4)) gift(g, sx, sy, 4.6 * dpr, q[2]); } // новогодние подарки и ёлки
  // игроки по сети: свои по банде/фракции — цветом фракции
  const myF = G.profile?.faction;
  for (const r of G.remotes.values()) {
    const [sx, sy] = toScreen(r.x, r.z);
    if (!inside(sx, sy, 4)) continue;
    g.fillStyle = myF && r.f === myF ? zoneColor(myF) : '#f1f3f5';
    g.strokeStyle = '#111'; g.lineWidth = 1.2 * dpr;
    g.beginPath(); g.arc(sx, sy, 3.4 * dpr, 0, TAU); g.fill(); g.stroke();
  }
  // бойцы на войне за территорию
  for (const wr of terr.wars.values()) {
    for (const m of wr.foes || []) {
      if (m.down > 0) continue;
      const [sx, sy] = toScreen(m.x, m.z);
      if (!inside(sx, sy, 4)) continue;
      g.fillStyle = '#ff4d4f'; g.strokeStyle = '#111'; g.lineWidth = 1.2 * dpr;
      g.beginPath(); g.arc(sx, sy, 3.4 * dpr, 0, TAU); g.fill(); g.stroke();
    }
  }
  // полиция (при розыске — мигает), разыскиваемые для полицейских
  if (G.police) {
    const wanted = G.crime?.wanted > 0;
    const blink = Math.floor(now / 250) % 2;
    for (const cp of G.police.cops) {
      if (!wanted && cp.role === 'guard') continue;
      const [sx, sy] = toScreen(cp.x, cp.z);
      if (!inside(sx, sy, 4)) continue;
      g.fillStyle = wanted && blink ? '#ff3b3b' : '#4c6ef5';
      g.beginPath(); g.arc(sx, sy, 3.5 * dpr, 0, TAU); g.fill();
    }
    for (const pv of G.police.cars) {
      const [sx, sy] = toScreen(pv.x, pv.z);
      if (!inside(sx, sy, 4)) continue;
      g.fillStyle = blink ? '#ff3b3b' : '#4c6ef5';
      g.fillRect(sx - 4 * dpr, sy - 4 * dpr, 8 * dpr, 8 * dpr);
    }
  }
  if (myF === 'police' && G.ai) {
    for (const b of G.ai.bots) {
      if (!b.wanted) continue;
      const [sx, sy] = toScreen(b.x, b.z);
      if (!inside(sx, sy, 4)) continue;
      g.fillStyle = '#ff8787'; g.strokeStyle = '#000'; g.lineWidth = 1;
      g.beginPath(); g.arc(sx, sy, 3.5 * dpr, 0, TAU); g.fill(); g.stroke();
    }
  }
  // цель GPS: за краем — прижата к кругу
  const t = gpsTarget();
  if (t) {
    let [sx, sy] = toScreen(t.x, t.z);
    const dx = sx - R, dy = sy - R, d = Math.hypot(dx, dy), lim = Ri - 11 * dpr;
    const col = G.job?.target ? '#ffd43b' : '#b197fc';
    if (d > lim) { sx = R + (dx / d) * lim; sy = R + (dy / d) * lim; badge(g, sx, sy, 6 * dpr, col, '●', '#fff'); }
    else pin(g, sx, sy, 9 * dpr, col);
  }
  // игрок
  const heading = v ? v.ry : pl.ry;
  arrow(g, R, R, rot - heading + Math.PI, 9 * dpr);
  g.restore();

  // кольцо
  g.lineWidth = ringW; g.strokeStyle = 'rgba(12,14,20,0.92)';
  g.beginPath(); g.arc(R, R, R - ringW / 2, 0, TAU); g.stroke();
  g.lineWidth = Math.max(1, dpr); g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.beginPath(); g.arc(R, R, R - ringW, 0, TAU); g.stroke();
  // цвет кольца: территория под ногами
  const own = G.territory && (() => { const z = ZONES.find((q) => pl.x >= q.x0 && pl.x < q.x1 && pl.z >= q.z0 && pl.z < q.z1); return z ? terr.owners[z.id] : null; })();
  g.lineWidth = Math.max(2, ringW * 0.45); g.strokeStyle = own ? zoneColor(own) : '#ff3045';
  g.globalAlpha = own ? 0.95 : 0.8;
  g.beginPath(); g.arc(R, R, R - ringW / 2, 0, TAU); g.stroke(); g.globalAlpha = 1;
  // север
  const na = Math.atan2(-cs, sn); // направление на мировой -Z
  const nx = R + Math.cos(na) * (R - ringW / 2), ny = R + Math.sin(na) * (R - ringW / 2);
  badge(g, nx, ny, Math.max(6.5 * dpr, ringW * 0.95), '#ff3045', 'N', '#fff');
  // расстояние до цели
  if (t && route.len) {
    const txt = fmtDist(route.len);
    g.font = `800 ${Math.round(10 * dpr)}px Arial, sans-serif`;
    const tw = g.measureText(txt).width + 12 * dpr, th = 15 * dpr, y = W - ringW - th - 4 * dpr;
    g.fillStyle = 'rgba(10,12,18,0.82)';
    roundRect(g, R - tw / 2, y, tw, th, th / 2); g.fill();
    g.fillStyle = G.job?.target ? '#ffd43b' : '#d0bfff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(txt, R, y + th / 2 + 0.5);
  }
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

// ================= Большая карта =================
const bm = { open: false, cx: 0, cz: 0, k: 0.3, ox: 0, oy: 0, dirty: true, raf: 0, ptrs: new Map(), last: 0, built: false };
// сдвиг центра карты: слева легенда, сверху — заголовок
function bmLayout(cv) {
  const lg = $('bm-legend');
  const lw = lg && !lg.classList.contains('collapsed') && cv.clientWidth > 620 ? lg.offsetWidth + 10 : 0;
  bm.ox = lw / 2; bm.oy = 20;
  return [cv.clientWidth - lw - 20, cv.clientHeight - 56];
}
function bmFitK(cv) { const [aw, ah] = bmLayout(cv); return Math.min(aw, ah) / ((SA() ? 3000 : HALF + 30) * 2); }

function buildBigMap() {
  const wrap = $('bigmap');
  wrap.innerHTML = `
    <canvas id="bigmap-canvas"></canvas>
    <div class="bm-top">
      <div class="bm-title"><b>Карта штата</b><span id="bm-sub">Нажмите на карту, чтобы поставить метку GPS</span></div>
      <div class="bm-btns">
        <button class="bm-btn" id="bm-clear" title="Убрать метку">⌫ Метка</button>
        <button class="bm-btn" id="bm-me" title="Ко мне">◎</button>
        <button class="bm-btn" id="bm-zin">+</button>
        <button class="bm-btn" id="bm-zout">−</button>
        <button class="bm-btn close" id="bigmap-close">✕</button>
      </div>
    </div>
    <div class="bm-legend" id="bm-legend"></div>
    <button class="bm-btn bm-legend-toggle" id="bm-legend-toggle">☰ Легенда</button>`;
  bm.built = true;
  const cv = $('bigmap-canvas');
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture?.(e.pointerId); bm.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }); bm.pinch = null; });
  cv.addEventListener('pointermove', (e) => {
    const p = bm.ptrs.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (bm.ptrs.size === 1) { bm.cx -= dx / bm.k; bm.cz -= dy / bm.k; bm.dirty = true; }
    else if (bm.ptrs.size === 2) {
      const [a, b] = [...bm.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (bm.pinch) { zoomAt(d / bm.pinch.d, mx, my); bm.cx -= (mx - bm.pinch.mx) / bm.k; bm.cz -= (my - bm.pinch.my) / bm.k; }
      bm.pinch = { d, mx, my };
    }
  });
  const up = (e) => {
    const p = bm.ptrs.get(e.pointerId);
    bm.ptrs.delete(e.pointerId);
    if (bm.ptrs.size < 2) bm.pinch = null;
    if (p && bm.ptrs.size === 0 && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 9 && performance.now() - p.t < 500 && !p.multi) tap(e.clientX, e.clientY);
    for (const q of bm.ptrs.values()) q.multi = true;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', (e) => { bm.ptrs.delete(e.pointerId); bm.pinch = null; });
  cv.addEventListener('pointerdown', () => { if (bm.ptrs.size > 1) for (const q of bm.ptrs.values()) q.multi = true; });
  cv.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX, e.clientY); }, { passive: false });
  $('bigmap-close').onclick = closeBigMap;
  $('bm-me').onclick = () => { bm.cx = G.player.x; bm.cz = G.player.z; bm.k = Math.max(bm.k, bmFitK(cv) * 2.2); bm.dirty = true; };
  $('bm-zin').onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(1.5, r.left + r.width / 2, r.top + r.height / 2); };
  $('bm-zout').onclick = () => { const r = cv.getBoundingClientRect(); zoomAt(1 / 1.5, r.left + r.width / 2, r.top + r.height / 2); };
  $('bm-clear').onclick = () => { G.waypoint = null; notify('Метка GPS удалена', 'info'); bm.dirty = true; };
  $('bm-legend-toggle').onclick = () => { $('bm-legend').classList.toggle('collapsed'); bmLayout(cv); bm.dirty = true; };
}

function zoomAt(f, sx, sy) {
  const cv = $('bigmap-canvas'), r = cv.getBoundingClientRect();
  const [wx, wz] = screenToWorld(sx, sy);
  const fit = bmFitK(cv);
  bm.k = clamp(bm.k * f, fit * 0.9, 5);
  // точка под пальцем остаётся на месте
  bm.cx = wx - (sx - r.left - r.width / 2 - bm.ox) / bm.k;
  bm.cz = wz - (sy - r.top - r.height / 2 - bm.oy) / bm.k;
  bm.dirty = true;
}
function screenToWorld(sx, sy) {
  const r = $('bigmap-canvas').getBoundingClientRect();
  return [bm.cx + (sx - r.left - r.width / 2 - bm.ox) / bm.k, bm.cz + (sy - r.top - r.height / 2 - bm.oy) / bm.k];
}
function worldToScreenCss(x, z) {
  const cv = $('bigmap-canvas');
  return [(x - bm.cx) * bm.k + cv.clientWidth / 2 + bm.ox, (z - bm.cz) * bm.k + cv.clientHeight / 2 + bm.oy];
}

function tap(sx, sy) {
  const r = $('bigmap-canvas').getBoundingClientRect();
  const lx = sx - r.left, ly = sy - r.top;
  // повторный тап по метке — убрать
  if (G.waypoint) {
    const [px, py] = worldToScreenCss(G.waypoint.x, G.waypoint.z);
    if (Math.hypot(px - lx, py - ly - 10) < 18) { G.waypoint = null; notify('Метка GPS удалена', 'info'); bm.dirty = true; return; }
  }
  // тап по значку — метка на объект
  let hit = null;
  for (const p of visiblePois()) { const [px, py] = worldToScreenCss(p.x, p.z); if (Math.hypot(px - lx, py - ly) < 14) { hit = p; break; } }
  const [wx, wz] = hit ? [hit.x, hit.z] : screenToWorld(sx, sy);
  if (Math.abs(wx) > ext() || Math.abs(wz) > ext()) return;
  G.waypoint = { x: wx, z: wz };
  const zName = SA() ? G.world.zoneName(wx, wz) : null;
  const zn = ZONES.find((q) => wx >= q.x0 && wx < q.x1 && wz >= q.z0 && wz < q.z1);
  const own = zn && terr.owners[zn.id];
  const d = computeRoute(G.player.x, G.player.z, wx, wz).reduce((s, p, i, a) => s + (i ? Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) : 0), 0);
  notify(`Метка GPS: ${hit ? hit.name : zName ? zName : zn ? zn.code + (own ? ' · ' + gangName(own) : '') : 'точка на карте'} · ${fmtDist(d)}`, 'info');
  bm.dirty = true;
}

const visiblePois = () => (G.world?.pois || []).filter((p) => p.type !== 'atm' && opts.cats[catOf(p.type)] !== false);

function renderLegend() {
  const el = $('bm-legend');
  if (!el) return;
  const n = countZones(terr.owners);
  const neutral = ZONES.length - GANGS.reduce((s, g) => s + n[g], 0);
  const my = G.profile?.faction;
  const rows = GANGS.map((g) => `<div class="lg-row${g === my ? ' me' : ''}"><i style="background:${zoneColor(g)}"></i><span>${gangName(g)}</span><b>${n[g]}</b></div>`).join('');
  const wars = [...terr.wars.values()].map((w) => `<div class="lg-war">⚔ ${ZONE_BY_ID.get(w.zone).code}: <span style="color:${zoneColor(w.att)}">${gangName(w.att)}</span> → <span style="color:${w.def ? zoneColor(w.def) : '#ced4da'}">${w.def ? gangName(w.def) : 'ничья'}</span></div>`).join('');
  const cats = POI_CATS.map((c) => `<button class="lg-chip${opts.cats[c.id] !== false ? ' on' : ''}" data-cat="${c.id}">${c.name}</button>`).join('');
  el.innerHTML = `
    <div class="lg-head"><span>Территории банд</span><button class="lg-chip${opts.zones ? ' on' : ''}" data-zones="1">${opts.zones ? 'вкл' : 'выкл'}</button></div>
    ${rows}<div class="lg-row"><i class="neutral"></i><span>Ничьи</span><b>${neutral}</b></div>${wars}
    <div class="lg-head">Объекты</div><div class="lg-chips">${cats}</div>`;
  el.querySelectorAll('[data-cat]').forEach((b) => (b.onclick = () => { opts.cats[b.dataset.cat] = opts.cats[b.dataset.cat] === false; saveOpts(); renderLegend(); bm.dirty = true; }));
  el.querySelector('[data-zones]').onclick = () => { opts.zones = !opts.zones; saveOpts(); renderLegend(); bm.dirty = true; };
  bm.legendRev = terr.rev;
}

function drawBig() {
  const cv = $('bigmap-canvas'), w = G.world, pl = G.player;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = cv.clientWidth, ch = cv.clientHeight;
  if (cv.width !== Math.round(cw * dpr) || cv.height !== Math.round(ch * dpr)) { cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr); }
  const g = cv.getContext('2d');
  const k = bm.k * dpr;                           // device px / м
  // не даём улететь далеко за карту
  const EXT = ext(); bm.cx = clamp(bm.cx, -EXT, EXT); bm.cz = clamp(bm.cz, -EXT, EXT);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = '#0d1216'; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(k, 0, 0, k, (cw / 2 + bm.ox) * dpr - bm.cx * k, (ch / 2 + bm.oy) * dpr - bm.cz * k);
  const hw = cw / 2 / bm.k, hh = ch / 2 / bm.k, ow = bm.ox / bm.k, oh = bm.oy / bm.k;
  const view = [bm.cx - hw - ow, bm.cz - hh - oh, bm.cx + hw - ow, bm.cz + hh - oh];
  if (SA()) { g.fillStyle = '#55719b'; g.fillRect(view[0], view[1], view[2] - view[0], view[3] - view[1]); blitStatic(g, view[0], view[1], view[2], view[3]); if (bm.k > 0.35) paintRoads(g, k, view); }
  else if (k <= staticScale * 1.25) { getStatic(); g.fillStyle = C.bg; g.fillRect(view[0], view[1], view[2] - view[0], view[3] - view[1]); blitStatic(g, view[0], view[1], view[2], view[3]); }
  else paintBase(g, w, 1 / k, view, k > 2.2);
  if (opts.zones) paintZones(g, k, view, true);
  strokeRoute(g, updateRoute(), 5 * dpr, k);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  const S = (x, z) => [(x - bm.cx) * bm.k + cw / 2 + bm.ox, (z - bm.cz) * bm.k + ch / 2 + bm.oy];
  // подписи территорий
  if (opts.zones) {
    const zpx = (SA() ? 200 : 156) * bm.k;
    if (zpx > 34) {
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `800 ${Math.round(clamp(zpx * 0.13, 9, 15))}px Arial, sans-serif`;
      for (const zn of ZONES) {
        const [sx, sy] = S(zn.cx, zn.z0 + 14);
        if (sx < -40 || sy < -40 || sx > cw + 40 || sy > ch + 40) continue;
        const own = terr.owners[zn.id], war = terr.wars.get(zn.id);
        g.fillStyle = own ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.35)';
        const [, sy0] = S(zn.cx, zn.z0);
        g.fillText(war ? '⚔ ' + zn.code : zn.code, sx, sy0 + clamp(zpx * 0.1, 8, 14));
      }
    }
  }
  // районы
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const fs = SA() ? Math.round(clamp(10 + bm.k * 6, 11, 17)) : Math.round(clamp(bm.k * 45, 10, 22));
  g.font = `900 ${fs}px Arial, sans-serif`;
  const placed = [];
  for (const [name, x, z, area] of w.districtLabels || []) {
    const [sx, sy] = S(x, z);
    if (area) { // много районов: сначала крупные, подписи не накладываются
      if (sx < -60 || sy < -20 || sx > cw + 60 || sy > ch + 20 || Math.sqrt(area) * bm.k < 26) continue;
      const hw = g.measureText(name).width / 2 + 5; if (placed.some((q) => Math.abs(q[0] - sx) < q[2] + hw && Math.abs(q[1] - sy) < fs + 5)) continue;
      placed.push([sx, sy, hw]);
    }
    g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeText(name, sx, sy);
    g.fillStyle = 'rgba(255,255,255,0.78)'; g.fillText(name, sx, sy);
  }
  // объекты
  const r = clamp(bm.k * 26, 8, 13);
  const names = bm.k > 1;
  for (const p of visiblePois()) {
    const [sx, sy] = S(p.x, p.z);
    if (sx < -20 || sy < -20 || sx > cw + 20 || sy > ch + 20) continue;
    badge(g, sx, sy, r, p.color, p.icon);
    if (names) {
      g.font = '700 11px Arial, sans-serif'; g.textBaseline = 'top';
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(p.name, sx, sy + r + 3);
      g.fillStyle = '#fff'; g.fillText(p.name, sx, sy + r + 3); g.textBaseline = 'middle';
    }
  }
  if (G.profile?.house != null && w.houses?.[G.profile.house]) { const h = w.houses[G.profile.house]; const [sx, sy] = S(h.x, h.z); badge(g, sx, sy, r, '#51cf66', '⌂'); }
  for (const rp of G.remotes.values()) {
    const [sx, sy] = S(rp.x, rp.z);
    g.fillStyle = G.profile?.faction && rp.f === G.profile.faction ? zoneColor(rp.f) : '#f1f3f5';
    g.strokeStyle = '#111'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(sx, sy, 4.5, 0, TAU); g.fill(); g.stroke();
  }
  const t = gpsTarget();
  if (t) { const [sx, sy] = S(t.x, t.z); pin(g, sx, sy, 13, G.job?.target ? '#ffd43b' : '#9775fa'); }
  // игрок: стрелка по направлению взгляда персонажа (карта ориентирована на север)
  const [px, py] = S(pl.x, pl.z);
  const pulse = (performance.now() / 1000) % 1.6 / 1.6;
  g.strokeStyle = `rgba(255,255,255,${0.6 * (1 - pulse)})`; g.lineWidth = 2;
  g.beginPath(); g.arc(px, py, 10 + pulse * 18, 0, TAU); g.stroke();
  const heading = pl.vehicle ? pl.vehicle.ry : pl.ry;
  arrow(g, px, py, Math.PI - heading, 12);
  // подзаголовок: расстояние до метки
  const sub = $('bm-sub');
  if (sub) sub.textContent = t && route.len ? `До метки ${fmtDist(route.len)} · нажмите на метку, чтобы убрать` : 'Нажмите на карту, чтобы поставить метку GPS';
  $('bm-clear')?.classList.toggle('hidden', !G.waypoint);
  if (bm.legendRev !== terr.rev) renderLegend();
}

function loop() {
  if (!bm.open) return;
  bm.raf = requestAnimationFrame(loop);
  if ($('bigmap').classList.contains('hidden')) { bm.open = false; input.enabled = true; return; }
  const now = performance.now();
  // перерисовка: при взаимодействии — каждый кадр, иначе ~6 раз в секунду (игрок движется, войны мигают)
  if (bm.dirty || now - bm.last > (terr.wars.size ? 80 : 160)) { bm.dirty = false; bm.last = now; drawBig(); }
}

export function openBigMap(o = {}) {
  const wrap = $('bigmap');
  if (!wrap || !G.world) return;
  if (!bm.built || !$('bm-legend')) buildBigMap();
  wrap.classList.remove('hidden');
  wrap.classList.add('vx-map');
  input.enabled = false;
  if (o.territories && !opts.zones) { opts.zones = true; saveOpts(); }
  const cv = $('bigmap-canvas');
  requestAnimationFrame(() => {
    const fit = bmFitK(cv);
    // открываем с центром на игроке, с умеренным приближением
    // весь город целиком
    bm.k = fit; bm.cx = 0; bm.cz = 0;
    if (SA()) { bm.k = fit * 3; bm.cx = G.player.x; bm.cz = G.player.z; } // штат большой — открываем свой город
    bm.dirty = true;
    renderLegend();
    if (!bm.open) { bm.open = true; loop(); }
  });
}

export function closeBigMap() {
  $('bigmap')?.classList.add('hidden');
  bm.open = false;
  cancelAnimationFrame(bm.raf);
  input.enabled = true;
}
