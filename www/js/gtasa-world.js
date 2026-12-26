// Мир на оригинальной карте GTA San Andreas. Повторяет интерфейс World (world.js), поэтому остальные
// системы игры работают без изменений; отличие — у каждой точки есть высота (y).
import * as THREE from '../lib/three.module.min.js';
import { G, rand, randi, pick, clamp, angleLerp } from './state.js';
import { Traffic } from './traffic.js';
import { GtaMap } from './gtasa-map.js';
import { PLACES } from './gtasa-places.js';
import { ruPlaces } from './gtaru-places.js';
import { RACES, SPOTS } from './races.js';
import { ZONE_NAMES } from './gtasa-names.js';
import { CAR_COLORS, CAR_MODELS } from './models.js';
import { nearbyVehicles } from './entities.js';
import { castCar, castPed, carFor, fleetColor, trimModels } from './district.js';
import { STANDS } from './fleet.js';
import { fleetHas } from './assets.js';
import { Atms } from './props.js';

const PARK_MODELS = ['sedan', 'hatch', 'hatch', 'suv', 'muscle', 'sedan', 'sport', 'van'];
const G0 = 18; // ускорение падения

export class GtaWorld {
  static async open(renderer, scene, settings, load = null) {
    const map = await GtaMap.open(renderer, scene, settings.graphics, './assets/gtasa/', load);
    if (!map) return null;
    if (load) { // «Русская зима»: все точки — у ближайшей к центру карты автомобильной дороги
      const P = map.paths; let cx = 0, cz = 0; const hd = Object.values(map.m.cells.hd || {});
      for (const b of hd) { cx += (b[0] + b[3]) / 2; cz += (b[2] + b[5]) / 2; }
      if (hd.length) { cx /= hd.length; cz /= hd.length; }
      const near = (r, car) => { let b = null, bd = Infinity; for (const i of P.around(cx, cz, r)) { if (car && !P.car(i)) continue; const d = (P.x(i) - cx) ** 2 + (P.z(i) - cz) ** 2; if (d < bd) { bd = d; b = i; } } return b; };
      const at = near(700, true) ?? near(1600, false) ?? near(3200, false);
      const spawn = at == null ? { x: cx, y: 60, z: cz } : { x: P.x(at), y: P.y(at) + 1.5, z: P.z(at) };
      return new GtaWorld(scene, map, settings, ruPlaces(spawn));
    }
    return new GtaWorld(scene, map, settings);
  }

  constructor(scene, map, settings, places = PLACES) {
    this.gta = true; this.scene = scene; this.map = map; this.col = map.col; this.paths = map.paths; this.quality = settings.graphics;
    const P = places; this._places = P;
    this.pois = [...P.pois.map((p) => ({ ...p })), ...(places === PLACES ? RACES : []).map((r) => ({ type: 'race', race: r.id, name: 'Гонка: ' + r.name, x: r.cp[0][0], y: r.cp[0][1], z: r.cp[0][2], color: '#ff3045', icon: '⚑' })), ...(places === PLACES ? SPOTS : []).map(([x, y, z], i) => ({ type: 'stunt', spot: i, name: `Трамплин №${i + 1}`, x, y, z, color: '#7048e8', icon: '⤴' }))]; this.houses = P.houses.map((h) => ({ ...h }));
    for (const k of ['spawn', 'jail', 'loaderPick', 'loaderDrop', 'mineDrop', 'taxiSpawn', 'vanSpawn', 'busSpawn', 'garbageBase', 'garbageDrop']) this[k] = P[k];
    this.spawns = P.spawns;
    this.porter = { pick: [[1702,1863],[1712,1862],[1722,1863],[1733,1861],[1776,1863],[1786,1862],[1796,1863],[1714,1876]].map(([x, z]) => ({ x, z, y: 12.58 })), drop: { x: 1757, z: 1859, y: 12.42 } };
    if (places !== PLACES) this.porter = { pick: [P.spawn], drop: P.spawn }; // чемоданы у вокзала Юнити
    this.trashBins = (map.m.bins || []).map(([x, y, z]) => ({ x, y, z }));
    this.parkSlots = (map.m.cars || []).map(([x, y, z, ry]) => ({ x, y, z, ry }));
    this.parked = []; this.colliders = []; this.trees = [];
    this.hints = new Map(); this.temp = [];
    for (const q of [...this.pois, ...this.houses, this.spawn, this.jail, this.jail.exit, this.loaderPick, this.loaderDrop, this.mineDrop, this.taxiSpawn, this.vanSpawn, this.busSpawn, this.garbageBase, this.garbageDrop, ...P.rocks, ...P.spawns.map((s) => s[1]), ...this.porter.pick, this.porter.drop]) this.addHint(q);
    const seen = new Set(), size = {}; this.districtLabels = [];
    for (const z of map.m.zones) { const s = (z.b[2] - z.b[0]) * (z.b[3] - z.b[1]); if (!size[z.k] || size[z.k][0] < s) size[z.k] = [s, z]; }
    for (const [k, [s, z]] of Object.entries(size)) if (ZONE_NAMES[k] && !seen.has(k)) { seen.add(k); this.districtLabels.push([ZONE_NAMES[k], (z.b[0] + z.b[2]) / 2, (z.b[1] + z.b[3]) / 2, s]); }
    this.districtLabels.sort((a, b) => b[3] - a[3]);
    this.props = new THREE.Group(); scene.add(this.props);
    this.buildArena(); this.buildJail(); this.buildRocks(); this.buildTreasures();
    this.atms = new Atms(this); this.atms.build();
    // светофоры и штрафы за проезд на красный (traffic.js) — ставятся поверх карты
    this.apply(settings);
  }

  apply(s) {
    this.drawDistance = s.drawDistance;
    const lim = { low: 900, medium: 1300, high: 1536 }[s.graphics] || 1300;
    this.map.lodDist = clamp(s.streamDistance || 768, 384, lim);
    this.map.hdDist = clamp(s.drawDistance, 120, s.graphics === 'low' ? 200 : s.graphics === 'medium' ? 260 : 380);
    this.fogFar = this.map.lodDist * 0.98; this.map.tex.smooth(s.graphics === 'low' ? 1 : 4);
  }

  // ---------- высота ----------
  addHint(q) { const k = Math.floor(q.x / 16) + '_' + Math.floor(q.z / 16); let l = this.hints.get(k); if (!l) this.hints.set(k, l = []); l.push(q); }
  hint(x, z, R = 10) {
    let b = null, bd = R; for (const q of this.temp) { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; b = q; } }
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const q of this.hints.get(cx + i + '_' + (cz + j)) || []) { const d = Math.hypot(q.x - x, q.z - z); if (d < bd) { bd = d; b = q; } }
    return b;
  }
  // запомнить высоту точки, у которой игра хранит только x и z (цель работы, метка, пациент…)
  note(q) { if (q && Number.isFinite(q.y)) { this.temp.push(q); if (this.temp.length > 60) this.temp.shift(); } return q; }
  roadY(x, z, R = 45) {
    const P = this.paths; let b = null, bd = R; for (const i of P.around(x, z, R)) { const d = Math.hypot(P.x(i) - x, P.z(i) - z) - (P.car(i) ? 0 : 1); if (d < bd) { bd = d; b = P.y(i); } } return b;
  }
  // Высота земли в точке, если прошлой высоты нет (телепорт, появление)
  resolveY(x, z, yh = null) {
    const h = yh ?? this.hint(x, z)?.y ?? this.roadY(x, z), c = this.col;
    if (h != null) return c.floor(x, z, h + 1.6) ?? c.floor(x, z, h + 6) ?? h + (c.at(x, z) ? 0 : 0.5);
    return c.floor(x, z) ?? Math.max(c.waterY(x, z) ?? 0, 0);
  }
  groundY(x, z, y = null) {
    if (y != null) return this.col.floor(x, z, y) ?? y;
    const pl = G.player, h = this.hint(x, z, 1.5);
    if (h) return this.col.floor(x, z, h.y + 0.8) ?? h.y;
    if (pl && pl.y > -200 && Math.hypot(pl.x - x, pl.z - z) < 60) { const f = this.col.floor(x, z, pl.y + 2.5); if (f != null) return f; }
    return this.resolveY(x, z);
  }
  // Дальний перенос игрока: затемнение, пока грузится район
  async travel(x, z, yh = null) {
    if (this.going) return; this.going = true;
    const pl = G.player, d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:60;background:#0b0f14;color:#dee2e6;display:flex;align-items:center;justify-content:center;font:700 18px Arial'; d.textContent = 'Загрузка района…'; document.body.append(d);
    try { const y = this.resolveY(x, z, yh); pl.x = x; pl.z = z; pl.y = y; pl._sx = x; pl._sz = z; pl._hold = true; pl.hintY = y; pl.camInit = false; await this.map.preload(x, y, z, 15000); } finally { d.remove(); this.going = false; }
  }
  loaded(x, z) { return this.col.has(x, z); }

  // Гравитация и опора для человека: возвращает новую высоту
  settle(e, dt = 0) {
    const far = e._sx == null || Math.hypot(e.x - e._sx, e.z - e._sz) > 6 || !(e.y > -200) || e._hold;
    const jump = e === G.player && far && !e._hold && G.gp && (e._sx == null || Math.hypot(e.x - e._sx, e.z - e._sz) > 120 || !this.loaded(e.x, e.z));
    e._sx = e.x; e._sz = e.z;
    // перенос игрока далеко (КПЗ, больница, дуэль, команды админа): догрузить район за экраном загрузки
    if (jump && !this.going && !this.map.ready?.(e.x, e.z)) this.travel(e.x, e.z, e.hintY);
    if (!this.loaded(e.x, e.z)) { if (far) e.y = this.resolveY(e.x, e.z, e.hintY); e._hold = true; e.fall = 0; return e.y; }
    if (far) { e.y = this.resolveY(e.x, e.z, e.hintY); e.hintY = null; e._hold = false; e.fall = 0; }
    const j = e.jumpY || 0, f = this.col.floor(e.x, e.z, e.y + j), w = this.col.waterY(e.x, e.z);
    let g = f; e.swim = false;
    if (w != null && e.y > w - 5 && (f == null || f < w - 1.3)) { g = w - 1.3; e.swim = e.y < w - 0.9; }
    if (g == null) return (e.y = this.resolveY(e.x, e.z)); // под ногами пусто — вернуть на поверхность
    if (g > e.y) { if (j) e.jumpY = Math.max(0, j - (g - e.y)); e.y = g; e.fall = 0; return g; }
    // земля ушла из-под прыжка: дальше обычное падение, с той же скоростью
    if (j > 0 && e.y - g > 0.45) { e.y += j; e.fall = -(e.vy || 0); e.jumpY = 0; e.vy = 0; }
    if (e.y - g > (e.fall ? 0 : 0.45) && dt > 0) {
      e.fall = (e.fall || 0) + G0 * dt; e.y -= e.fall * dt;
      if (e.y <= g) { if (e === G.player && !e.swim && e.fall > 13) e.hurt((e.fall - 13) * 7, 'Падение с высоты'); if (e.fall > 5) e.landT = 0.25; e.impact = e.fall; e.y = g; e.fall = 0; }
    } else { if (j > 0) e.jumpY = j + e.y - g; e.y = g; e.fall = 0; }
    return e.y;
  }

  // Опора машины: высота, наклон, прыжки с трамплинов
  settleCar(v, dt = 0) {
    if (v.spec.kind === 'boat') { const w = this.loaded(v.x, v.z) ? this.col.waterY(v.x, v.z) : null, g = this.col.floor(v.x, v.z, v.y + 2); if (w != null && (g == null || g < w)) { v.y = w; v._sx = v.x; v._sz = v.z; v.hintY = null; v.vy = 0; v.pitch = v.roll = 0; v.sunk = false; return; } } // катер держится на воде
    const far = v._sx == null || Math.hypot(v.x - v._sx, v.z - v._sz) > 8 || v._hold; v._sx = v.x; v._sz = v.z;
    if (!this.loaded(v.x, v.z)) { if (far) v.y = this.resolveY(v.x, v.z, v.hintY); v._hold = true; v.vy = 0; return; }
    if (far) { v.y = this.resolveY(v.x, v.z, v.hintY); v.hintY = null; v._hold = false; v.vy = 0; v.pitch = v.roll = null; }
    const c = this.col, L = v.spec.len * 0.36, W = v.spec.wid * 0.42, s = Math.sin(v.ry), k = Math.cos(v.ry), h = (a, b) => c.floor(v.x + s * a + k * b, v.z + k * a - s * b, v.y + 0.35, 0.75);
    const m = h(0, 0), f = h(L, 0), r = h(-L, 0), w = c.waterY(v.x, v.z); let g = f != null && r != null ? Math.max((f + r) / 2, m ?? -1e9) : m ?? f ?? r;
    v.sunk = false; if (w != null && v.y > w - 5 && (g == null || g < w - 1.4)) { g = w - 1.4; v.sunk = v.y < w - 0.8; }
    if (g == null) { v.y = this.resolveY(v.x, v.z); return; }
    const y0 = v.y; v.vy = (v.vy || 0) - G0 * dt; const p = y0 + v.vy * dt;
    if (dt <= 0) { if (Math.abs(g - y0) < 2) v.y = g; v.vy = 0; } else if (p <= g + 0.03 || Math.abs(v.speed) < 3 && y0 - g < 0.4 && v.vy < 1) {
      if (v.vy < -9 && y0 - g < 1) v.dmg.land(-v.vy);
      v.y = g > y0 ? y0 + (g - y0) * Math.min(1, dt * 22) : g; v.air = false;
      const lim = Math.abs(v.speed) * 0.6; v.vy = clamp(v.vy < -1 ? (v.y - y0) / dt : v.vy + ((v.y - y0) / dt - v.vy) * 0.3, -lim - 1, lim);
    } else { v.y = p; v.air = true; }
    if (v.sunk) { v.speed *= Math.exp(-dt * 2.5); if (v.engine) { v.engine = false; } }
    if (!v.air) {
      const a = h(0, W), b = h(0, -W), tp = f != null && r != null ? Math.atan2(r - f, L * 2) : 0, tr = a != null && b != null ? Math.atan2(a - b, W * 2) : 0, q = v.pitch == null || dt <= 0 ? 1 : Math.min(1, dt * 12);
      v.pitch = (v.pitch || 0) + (clamp(tp, -0.7, 0.7) - (v.pitch || 0)) * q; v.roll = (v.roll || 0) + (clamp(tr, -0.5, 0.5) - (v.roll || 0)) * q;
    }
  }

  // ---------- столкновения ----------
  collide(x, z, r, y = null) { if (!this.loaded(x, z)) return { x, z, hit: false }; return this.col.collide(x, z, r, y ?? this.groundY(x, z)); }
  // Проход машины от старой точки к новой мелкими шагами — тонкие стены не пробиваются на скорости
  sweep(v, nx, nz) {
    const vy = v.gy ?? v.y, off = v.spec.len * 0.28 * (v.reach ?? 1), fx = Math.sin(v.ry), fz = Math.cos(v.ry), dx = nx - v.x, dz = nz - v.z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.7)), B = v.kind !== 'remote' && this.map.breaks, out = { x: v.x, z: v.z, hit: false, px: 0, pz: 0, end: 0 };
    let mo = 0, we = 0;
    if (!this.loaded(nx, nz)) return { ...out, hold: true };
    for (let i = 0; i < n; i++) {
      out.x += dx / n; out.z += dz / n; let ax = 0, az = 0;
      if (B) for (const s of [1, -1]) if (B.sweep(v, out.x + fx * off * s, out.z + fz * off * s, vy, off * s)) out.slow = true; // сбитые предметы дорогу не держат
      if (out.slow && i < n - 1) break; // скорость изменилась — остаток пути в следующем кадре
      for (const s of [1, -1]) {
        const cx = out.x + fx * off * s, cz = out.z + fz * off * s, y = Math.max(vy, this.col.floor(cx, cz, vy + 0.35, 0.75) ?? vy), r = this.col.collide(cx, cz, v.radius, y, 0.62, Math.max(1.3, v.spec.h * 0.8));
        if (r.hit) { const ex = r.x - cx, ez = r.z - cz, d = Math.hypot(ex, ez); ax += ex; az += ez; mo += s * d; we += d; }
      }
      if (ax || az) { out.x += ax; out.z += az; out.px += ax; out.pz += az; out.hit = true; if (n > 1) break; }
    }
    out.end = mo / (we || 1); return out;
  }
  free(x, z, y1, x2, z2, y2) { return this.col.ray(x, y1, z, x2, y2, z2) >= 0.999; }
  isOnRoad(x, z) { const r = this.paths.road(x, z, G.player?.y, 40); return !!r && r.d < r.half; }
  zoneName(x, z) { return this.map.zoneAt(x, z); }

  // ---------- точки ----------
  // свободное место у дороги: {x,z,y,ry}
  roadSpotNear(x, z) {
    const P = this.paths, y = this.hint(x, z)?.y ?? (G.player && Math.hypot(G.player.x - x, G.player.z - z) < 40 ? G.player.y : null), c = [];
    for (let R = 60; R < 700 && c.length < 12; R *= 2) { c.length = 0; for (const i of P.around(x, z, R)) if (P.car(i)) for (const k of P.links(i)) { if (!P.car(P.to[k]) || !(P.lane[k] & 7)) continue; for (const u of [0.25, 0.5, 0.75]) { const p = P.lanePoint(i, k, u, 9); if (p.len < 9) continue; p.d = Math.hypot(p.x - x, p.z - z) + (y == null ? 0 : Math.abs(p.y - y) * 3); if (p.d > 5) c.push(p); } } }
    c.sort((a, b) => a.d - b.d);
    for (const p of c.slice(0, 80)) { if (G.vehicles.some((v) => Math.hypot(v.x - p.x, v.z - p.z) < 6)) continue; const f = this.col.floor(p.x, p.z, p.y + 1.5); if (f != null) { if (Math.abs(f - p.y) > 2.5 || this.col.collide(p.x, p.z, 1.3, f, 0.62, 1.6).hit) continue; p.y = f; } return this.note({ x: p.x, z: p.z, y: p.y, ry: p.ry }); }
    return null;
  }
  // curb — точка у проезжей части (пассажир такси, остановка)
  randomSidewalk(a, b, curb = false) {
    const pl = G.player, P = this.paths; for (const R of [1, 1, 1, 1, 1, 1, 1, 1, 1.8, 1.8, 1.8, 1.8, 4, 4, 4]) { const i = P.random(pl.x, pl.z, a, b * R, false, pl.y > -200 ? pl.y : null); if (i < 0) continue; if (curb) { const r = P.road(P.x(i), P.z(i), P.y(i), 25); if (!r || r.d > r.half + 3) continue; } return this.note({ x: P.x(i) + rand(-0.8, 0.8), y: P.y(i), z: P.z(i) + rand(-0.8, 0.8) }); }
    const i = P.nearest(pl.x, pl.z, null, true); return this.note({ x: P.x(i), y: P.y(i), z: P.z(i) });
  }

  // ---------- трафик ----------
  // placeCar(v, далеко ли можно, минимум, максимум): поставить на свою полосу
  placeCar(v, a = 70, b = 210) {
    const P = this.paths, pl = G.player || this.spawn, py = pl.y > -200 ? pl.y : null;
    for (let t = 0; t < 14; t++) {
      const i = P.random(pl.x, pl.z, a, b, true, py); if (i < 0) break;
      const L = P.links(i).filter((k) => P.car(P.to[k]) && P.lane[k] & 7); if (!L.length) continue;
      const k = pick(L), lane = randi(0, (P.lane[k] & 7) - 1), p = P.lanePoint(i, k, rand(0.1, 0.5), lane);
      if (G.vehicles.some((o) => o !== v && Math.hypot(o.x - p.x, o.z - p.z) < 9)) continue;
      v.ai = { i, k, lane, wait: 0 }; v.x = p.x; v.z = p.z; v.ry = p.ry; v.hintY = p.y; v._sx = null; v.speed = 6; v.group.visible = true; v.sync(0); castCar(v); return true;
    }
    v.ai = null; v.x = pl.x; v.z = pl.z + 400; v.speed = 0; v._sx = null; v.group.visible = false; return false;
  }
  // точка, в которую едет машина ИИ; выбирает поворот в конце участка
  steer(v) {
    const P = this.paths, a = v.ai; let p = P.lanePoint(a.i, a.k, 1, a.lane);
    const dx = Math.sin(p.ry), dz = Math.cos(p.ry), rest = (p.x - v.x) * dx + (p.z - v.z) * dz;
    if (rest < Math.max(5, Math.abs(v.speed) * 0.45)) {
      const j = P.to[a.k], all = P.links(j).filter((k) => P.car(P.to[k]) && P.lane[k] & 7), back = all.filter((k) => P.to[k] !== a.i);
      const n = back.length ? pick(back) : all[0]; if (n == null) return null;
      a.i = j; a.k = n; a.lane = Math.min(a.lane, (P.lane[n] & 7) - 1); p = P.lanePoint(a.i, a.k, 1, a.lane);
      a.turn = Math.abs(Math.atan2(Math.sin(p.ry - v.ry), Math.cos(p.ry - v.ry)));
    }
    // ведём не к концу участка, а к точке на полосе впереди себя
    const s = P.lanePoint(a.i, a.k, 0, a.lane), L = Math.max(1, p.len), u = clamp((((v.x - s.x) * (p.x - s.x) + (v.z - s.z) * (p.z - s.z)) / L + 7 + Math.abs(v.speed) * 0.5) / L, 0, 1);
    return P.lanePoint(a.i, a.k, u, a.lane);
  }
  // Узел дороги, через который полиции ехать к игроку
  chasePoint(v, P0) {
    const P = this.paths, pl = G.player, now = performance.now();
    if (!P0.path || now - P0.pt > 4000) { P0.path = P.route(v.x, v.z, pl.x, pl.z, v.y, pl.y).slice(1); P0.pt = now; P0.pi = 0; }
    while (P0.pi < P0.path.length - 1 && Math.hypot(P0.path[P0.pi][0] - v.x, P0.path[P0.pi][1] - v.z) < 9) P0.pi++;
    return P0.path[P0.pi];
  }

  // ---------- пешеходы ----------
  placePed(p, a = 15, b = 110) {
    const P = this.paths, pl = G.player || this.spawn, i = P.random(pl.x, pl.z, a, b, false, pl.y > -200 ? pl.y : null);
    if (i < 0) { p.x = pl.x + 300; p.z = pl.z; p.ai.node = -1; p.hintY = null; p._sx = null; return false; }
    p.x = P.x(i) + rand(-1, 1); p.z = P.z(i) + rand(-1, 1); p.hintY = P.y(i) + 0.3; p._sx = null; p.ai.node = i; p.ai.prev = -1; p.ai.tx = p.x; p.ai.tz = p.z; this.nextPed(p); castPed(p); return true;
  }
  nextPed(p) {
    const P = this.paths, a = p.ai; if (a.node == null || a.node < 0) { const n = P.nearest(p.x, p.z, p.y, false); if (n < 0) return; a.node = n; a.prev = -1; } else {
      const l = P.links(a.node).filter((k) => !P.car(P.to[k])), f = l.filter((k) => P.to[k] !== a.prev), k = pick(f.length ? f : l); if (k == null) { a.idle = 5; return; } a.prev = a.node; a.node = P.to[k];
    }
    a.tx = P.x(a.node) + rand(-0.9, 0.9); a.tz = P.z(a.node) + rand(-0.9, 0.9);
  }

  // ---------- припаркованные машины ----------
  spawnParked(Vehicle) {
    // техника на своих местах из оригинала: лодки у причалов, вертолёты, самолёты, служебные машины. Не заперта
    for (const [model, l] of Object.entries(STANDS)) if (fleetHas(model) && CAR_MODELS[model].kind !== 'trailer') for (const [x, y, z, ry] of l) this.parkSlots.push({ x, y, z, ry, model, open: true });
    this.Vehicle = Vehicle; this.parkMax = { low: 5, medium: 9, high: 16 }[this.quality] || 9; }
  updateParked(px, pz) {
    if (!this.Vehicle || G.online) return;
    for (let i = this.parked.length - 1; i >= 0; i--) { const v = this.parked[i]; if (v.kind !== 'parked' || v.driver || v.disposed) { this.parked.splice(i, 1); if (v.slot) v.slot.used = true; continue; } if (Math.hypot(v.x - px, v.z - pz) > 170) { v.slot.car = null; v.dispose(); this.parked.splice(i, 1); } }
    if (this.parked.length >= this.parkMax) return;
    let b = null, bd = 130; for (const s of this.parkSlots) { if (s.car || s.used) continue; const d = Math.hypot(s.x - px, s.z - pz); const q = s.open ? d * 0.5 : d; if (q < bd && d < 165 && d > 25 && this.loaded(s.x, s.z)) { bd = q; b = s; } }
    if (!b || nearbyVehicles(b.x, b.z, 6).length) { if (b) b.used = true; return; }
    const pm = b.model || Math.random() < 0.85 && carFor(b.x, b.z) || pick(PARK_MODELS), v = new this.Vehicle(pm, fleetHas(pm) ? fleetColor(pm) : pick(CAR_COLORS), b.x, b.z, b.ry, { kind: 'parked', locked: !b.open, y: b.y }); v.slot = b; b.car = v; this.parked.push(v);
  }

  update(dt, px, pz) {
    const pl = G.player; trimModels(dt); this.map.update(dt, px, pl?.y ?? 0, pz); this.atms?.update(px, pz, dt);
    this.pt = (this.pt || 0) - dt; if (this.pt < 0) { this.pt = 0.35; if (!G.interior) this.updateParked(px, pz); for (const o of this.props.children) o.visible = Math.hypot(o.position.x - px, o.position.z - pz) < 260; }
  }
  setNight(k) { this.night = k; }

  // ---------- постройки игры, которых нет в оригинале ----------
  box(x, z, y, w, d, h, m, cover) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y + h / 2, z); b.castShadow = b.receiveShadow = true; this.props.add(b);
    const c = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h, y0: y - 1, y1: y + h, top: !cover }; this.col.extra.push(c); return c;
  }
  buildArena() {
    const { cx, cz, y } = this._places.arena, W = 26, D = 21, wallM = new THREE.MeshStandardMaterial({ color: '#8d2430', roughness: 0.8 }), block = new THREE.MeshStandardMaterial({ color: '#9a9ea6', roughness: 0.9 }), wood = new THREE.MeshStandardMaterial({ color: '#8a6a3a', roughness: 0.85 });
    for (const s of [-1, 1]) { this.box(cx, cz + s * D, y, W * 2, 0.5, 1.8, wallM, true); this.box(cx + s * W, cz, y, 0.5, D * 2, 1.8, wallM, true); }
    const covers = [], C = (x, z, w, d, h, m) => covers.push(this.box(cx + x, cz + z, y, w, d, h, m, true));
    for (const s of [-1, 1]) { C(-12, s * 9, 4, 1, 1.3, block); C(12, s * 9, 4, 1, 1.3, block); C(0, s * 6, 1.4, 1.4, 1.4, wood); C(-20, s * 3, 1.3, 1.3, 1.3, wood); C(20, s * 3, 1.3, 1.3, 1.3, wood); }
    C(-6, 0, 1.2, 3, 1.9, block); C(6, 0, 1.2, 3, 1.9, block);
    this.arena = { cx, cz, y, minX: cx - W + 1, maxX: cx + W - 1, minZ: cz - D + 1, maxZ: cz + D - 1, covers, spawns: [{ x: cx, y, z: cz - D + 4, ry: 0 }, { x: cx, y, z: cz + D - 4, ry: Math.PI }] };
    this.arena.spawns.forEach((s) => this.addHint(s)); this.addHint({ x: cx, y, z: cz + D + 5 });
  }
  buildJail() {
    const { x, y, z } = this.jail, w = 5.6, d = 4.6, h = 2.9, n = [], bar = new THREE.CylinderGeometry(0.03, 0.03, h, 5);
    for (let i = 0; i <= w / 0.28; i++) for (const s of [-1, 1]) n.push([x - w / 2 + i * 0.28, z + s * d / 2]);
    for (let i = 0; i <= d / 0.28; i++) for (const s of [-1, 1]) n.push([x + s * w / 2, z - d / 2 + i * 0.28]);
    const M = new THREE.InstancedMesh(bar, new THREE.MeshStandardMaterial({ color: '#6b7078', metalness: 0.7, roughness: 0.45 }), n.length), q = new THREE.Matrix4(); n.forEach((p, i) => M.setMatrixAt(i, q.makeTranslation(p[0] - x, h / 2, p[1] - z))); M.position.set(x, y, z); M.castShadow = true; this.props.add(M);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.3, 0.15, d + 0.3), new THREE.MeshStandardMaterial({ color: '#4a4e55', roughness: 0.9 })); roof.position.set(x, y + h, z); this.props.add(roof);
    for (const s of [-1, 1]) { this.col.extra.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z + s * d / 2 - 0.15, maxZ: z + s * d / 2 + 0.15, y0: y - 1, y1: y + h }, { minX: x + s * w / 2 - 0.15, maxX: x + s * w / 2 + 0.15, minZ: z - d / 2, maxZ: z + d / 2, y0: y - 1, y1: y + h }); }
  }
  buildTreasures() { // холмики кладов: видны всем, а копать можно только с лицензией (логика — в gameplay.js)
    const M = new THREE.MeshStandardMaterial({ color: '#6e4f30', roughness: 1 });
    this.treasures = (this._places.treasures || []).map((p) => {
      const g = new THREE.Group();
      const disc = new THREE.Mesh(new THREE.CircleGeometry(1.25, 20), M); disc.rotation.x = -Math.PI / 2; disc.position.y = 0.05;
      const mound = new THREE.Mesh(new THREE.ConeGeometry(0.6, 0.45, 12), M); mound.position.y = 0.18;
      g.add(disc, mound); g.position.set(p.x, this.groundY(p.x, p.z), p.z); this.props.add(g);
      return { x: p.x, z: p.z };
    });
  }

  buildRocks() {
    const M = [new THREE.MeshStandardMaterial({ color: '#7d6f5f', roughness: 0.95, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#a8853a', roughness: 0.45, metalness: 0.6, flatShading: true })];
    this.minerRocks = this._places.rocks.map((p, i) => { const g = new THREE.IcosahedronGeometry(1.5, 1), a = g.attributes.position; for (let k = 0; k < a.count; k++) { const s = 1 + 0.22 * Math.sin(a.getX(k) * 5 + i) * Math.cos(a.getY(k) * 4 + a.getZ(k) * 3); a.setXYZ(k, a.getX(k) * s, a.getY(k) * s * 0.8, a.getZ(k) * s); } g.computeVertexNormals(); const m = new THREE.Mesh(g, M[i % 2]); m.position.set(p.x, p.y + 0.6, p.z); m.castShadow = true; this.props.add(m); this.col.extra.push({ minX: p.x - 1.2, maxX: p.x + 1.2, minZ: p.z - 1.2, maxZ: p.z + 1.2, y0: p.y - 1, y1: p.y + 1.6 }); const t = i / PLACES.rocks.length * 6.283; return this.note({ x: p.x - Math.cos(t) * 2.4, y: p.y, z: p.z + Math.sin(t) * 2.4, mesh: m }); });
    for (const r of this.minerRocks) this.addHint(r);
  }
}

// Управление машиной ИИ на карте GTA: цель берётся из дорожного графа
// aiAngle (на сколько радиан машине v повернуть, чтобы поехать к точке p) живёт в angles.js — здесь ради тех, кто брал её отсюда
