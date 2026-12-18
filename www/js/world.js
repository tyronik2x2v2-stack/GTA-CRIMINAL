// Генерация города: дороги, кварталы, здания, точки интереса, коллизии и карта.
import * as THREE from '../lib/three.module.min.js';
import * as TX from './textures.js';
import { mat, makeCar, CAR_COLORS } from './models.js';
import { rand, randi, pick } from './state.js';

export const N = 10;          // кварталов по стороне
export const LOT = 64;        // размер квартала
export const ROAD = 14;       // ширина дороги
export const CELL = LOT + ROAD;
export const HALF = (N * CELL) / 2;
export const SIDEWALK_H = 0.2;
export const roadLine = (i) => -HALF + i * CELL;
export const blockCenter = (i) => -HALF + i * CELL + CELL / 2;

// ---------- Слияние геометрий ----------
function mergeGeos(list) {
  let vCount = 0, iCount = 0;
  for (const g of list) {
    vCount += g.attributes.position.count;
    iCount += g.index ? g.index.count : g.attributes.position.count;
  }
  const pos = new Float32Array(vCount * 3);
  const nor = new Float32Array(vCount * 3);
  const uv = new Float32Array(vCount * 2);
  const idx = new Uint32Array(iCount);
  let vo = 0, io = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3);
    nor.set(g.attributes.normal.array, vo * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, vo * 2);
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo;
    } else {
      for (let i = 0; i < n; i++) idx[io++] = vo + i;
    }
    vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

// Плоскость на земле (XZ) с повтором UV
function groundPlane(x, z, w, d, y, uRep, vRep, rotate = false) {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    let u = uv.getX(i), v = uv.getY(i);
    if (rotate) [u, v] = [v, u];
    uv.setXY(i, u * uRep, v * vRep);
  }
  g.translate(x, y, z);
  return g;
}

// Стены здания с UV по размерам (1 окно = 4м x 3.5м, текстура = 4x4 окна)
function wallsGeo(x, z, w, d, h, y0 = 0, floorH = 3.5) {
  const parts = [];
  const faces = [
    [w, 0, d / 2, 0],
    [w, 0, -d / 2, Math.PI],
    [d, w / 2, 0, Math.PI / 2],
    [d, -w / 2, 0, -Math.PI / 2],
  ];
  for (const [len, ox, oz, ry] of faces) {
    const g = new THREE.PlaneGeometry(len, h);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / 16, (uv.getY(i) * h) / (floorH * 4));
    g.rotateY(ry);
    g.translate(x + ox, y0 + h / 2, z + oz);
    parts.push(g);
  }
  return parts;
}

function roofGeo(x, z, w, d, y) {
  return groundPlane(x, z, w, d, y, w / 8, d / 8);
}

// ---------- Мир ----------
export class World {
  constructor(scene, quality = 'medium') {
    this.scene = scene;
    this.quality = quality;
    this.colliders = [];
    this.grid = new Map();
    this.pois = [];
    this.houses = [];
    this.parkSpots = [];
    this.nightMats = [];     // материалы, которые светятся ночью
    this.minerRocks = [];
    this.lampMat = null;
    this.buckets = {};       // материал -> список геометрий
    this.mats = {};
    this.trees = [];
    this.lamps = [];
    this.props = new THREE.Group();
    scene.add(this.props);
    this.build();
  }

  bucket(name, geo) {
    (this.buckets[name] || (this.buckets[name] = [])).push(...(Array.isArray(geo) ? geo : [geo]));
  }

  addCollider(minX, minZ, maxX, maxZ, tag = 'bld') {
    const c = { minX, minZ, maxX, maxZ, tag };
    this.colliders.push(c);
    const cs = 24;
    for (let gx = Math.floor(minX / cs); gx <= Math.floor(maxX / cs); gx++)
      for (let gz = Math.floor(minZ / cs); gz <= Math.floor(maxZ / cs); gz++) {
        const k = gx + ',' + gz;
        if (!this.grid.has(k)) this.grid.set(k, []);
        this.grid.get(k).push(c);
      }
  }

  // Выталкивает круг (x,z,r) из коллайдеров. Возвращает {x,z,hit}
  collide(x, z, r) {
    const cs = 24;
    let hit = false;
    const gx = Math.floor(x / cs), gz = Math.floor(z / cs);
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++) {
        const list = this.grid.get(gx + i + ',' + (gz + j));
        if (!list) continue;
        for (const c of list) {
          const px = Math.max(c.minX, Math.min(x, c.maxX));
          const pz = Math.max(c.minZ, Math.min(z, c.maxZ));
          const dx = x - px, dz = z - pz;
          const d2 = dx * dx + dz * dz;
          if (d2 < r * r) {
            hit = true;
            if (d2 > 1e-6) {
              const d = Math.sqrt(d2);
              x = px + (dx / d) * r;
              z = pz + (dz / d) * r;
            } else {
              // центр внутри — выталкиваем к ближайшей грани
              const l = x - c.minX, rr = c.maxX - x, t = z - c.minZ, b = c.maxZ - z;
              const m = Math.min(l, rr, t, b);
              if (m === l) x = c.minX - r; else if (m === rr) x = c.maxX + r;
              else if (m === t) z = c.minZ - r; else z = c.maxZ + r;
            }
          }
        }
      }
    const lim = HALF + 60;
    if (x < -lim) { x = -lim; hit = true; } if (x > lim) { x = lim; hit = true; }
    if (z < -lim) { z = -lim; hit = true; } if (z > lim) { z = lim; hit = true; }
    return { x, z, hit };
  }

  // Высота земли: тротуары/кварталы приподняты
  groundY(x, z) {
    const lx = x + HALF, lz = z + HALF;
    if (lx < 0 || lz < 0 || lx > N * CELL || lz > N * CELL) return 0;
    const ox = lx % CELL, oz = lz % CELL;
    const r = ROAD / 2;
    if (ox > r && ox < CELL - r && oz > r && oz < CELL - r) return SIDEWALK_H;
    return 0;
  }

  isOnRoad(x, z) { return this.groundY(x, z) === 0 && Math.abs(x) < HALF + 7 && Math.abs(z) < HALF + 7; }

  district(bx, bz) {
    const key = bx + ',' + bz;
    if (POI_BLOCKS[key]) return POI_BLOCKS[key];
    if (bx >= 3 && bx <= 6 && bz >= 3 && bz <= 6) return 'downtown';
    if ((bx <= 2 && bz <= 4) || (bx >= 7 && bz >= 6) || (bx >= 7 && bz >= 3 && bz <= 5 && bx >= 8)) return 'residential';
    if ((bx <= 2 && bz >= 7) || (bx >= 7 && bz <= 2)) return 'industrial';
    return 'midrise';
  }

  build() {
    this.makeMaterials();
    this.buildGround();
    this.buildRoads();
    for (let bx = 0; bx < N; bx++)
      for (let bz = 0; bz < N; bz++) this.buildBlock(bx, bz);
    this.buildLamps();
    this.buildTrees();
    this.buildHills();
    this.flushBuckets();
    this.buildMinimap();
  }

  makeMaterials() {
    const pal = [
      ['#8f9aa6', '#2b3d52', '#5d6670', 1],
      ['#c9b79c', '#34465a', '#7a6b58', 0],
      ['#b8bcc2', '#1f3b5c', '#9aa3ad', 1],
      ['#9e6d55', '#2f3f4f', '#6a4a3a', 0],
      ['#d8d2c4', '#3a4b5e', '#8b857a', 0],
      ['#5d6b7a', '#3d6e9e', '#3a4550', 1],
    ];
    pal.forEach((p, i) => {
      const f = TX.facade(p[0], p[1], p[2], p[3]);
      const m = new THREE.MeshLambertMaterial({ map: f.map, emissiveMap: f.emissive, emissive: '#ffffff', emissiveIntensity: 0 });
      this.mats['f' + i] = m;
      this.nightMats.push(m);
    });
    const houseCols = ['#e8dcc0', '#c8d8e0', '#e0c0b0', '#d0e0c0'];
    houseCols.forEach((c, i) => {
      const f = TX.facade(c, '#3a4b5e', '#ffffff', 0);
      const m = new THREE.MeshLambertMaterial({ map: f.map, emissiveMap: f.emissive, emissive: '#ffffff', emissiveIntensity: 0 });
      this.mats['h' + i] = m;
      this.nightMats.push(m);
    });
    const b = TX.brick();
    this.mats.brick = new THREE.MeshLambertMaterial({ map: b });
    this.mats.roof = new THREE.MeshLambertMaterial({ map: TX.roof() });
    this.mats.houseRoof = new THREE.MeshLambertMaterial({ color: '#7a3b2e', flatShading: true });
    this.mats.road = new THREE.MeshLambertMaterial({ map: TX.asphalt(true) });
    this.mats.inter = new THREE.MeshLambertMaterial({ map: TX.asphalt(false) });
    this.mats.cross = new THREE.MeshLambertMaterial({ map: TX.crosswalk() });
    this.mats.side = new THREE.MeshLambertMaterial({ map: TX.sidewalk() });
    this.mats.grass = new THREE.MeshLambertMaterial({ map: TX.grass() });
    this.mats.dirt = new THREE.MeshLambertMaterial({ map: TX.dirt() });
    this.mats.concrete = new THREE.MeshLambertMaterial({ color: '#b5b1a8' });
    this.mats.plaza = new THREE.MeshLambertMaterial({ map: TX.sidewalk(), color: '#d8d0c0' });
    this.mats.metal = new THREE.MeshLambertMaterial({ color: '#8a9096' });
    this.mats.hangar = new THREE.MeshLambertMaterial({ color: '#7d8a94' });
  }

  buildGround() {
    const g = new THREE.PlaneGeometry(4000, 4000);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 400, uv.getY(i) * 400);
    const m = new THREE.Mesh(g, this.mats.grass);
    m.position.y = -0.02;
    m.receiveShadow = true;
    this.scene.add(m);
  }

  buildRoads() {
    const r = ROAD;
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j < N; j++) {
        const a = roadLine(j) + r / 2, b = roadLine(j + 1) - r / 2;
        const len = b - a, mid = (a + b) / 2;
        const cw = 4; // пешеходный переход
        // вдоль Z (вертикальные дороги x = const)
        this.bucket('road', groundPlane(roadLine(i), mid, r, len - cw * 2, 0, 1, (len - cw * 2) / 12));
        this.bucket('cross', groundPlane(roadLine(i), a + cw / 2, r, cw, 0, r / 12, 1, true));
        this.bucket('cross', groundPlane(roadLine(i), b - cw / 2, r, cw, 0, r / 12, 1, true));
        // вдоль X
        const h = groundPlane(mid, roadLine(i), len - cw * 2, r, 0, (len - cw * 2) / 12, 1, true);
        // повернём UV: текстура разметки идёт вдоль V, для горизонтальных дорог меняем местами
        const uv = h.attributes.uv;
        for (let k = 0; k < uv.count; k++) { const u = uv.getX(k), v = uv.getY(k); uv.setXY(k, v, u); }
        this.bucket('road', h);
        const c1 = groundPlane(a + cw / 2, roadLine(i), cw, r, 0, 1, r / 12);
        const c2 = groundPlane(b - cw / 2, roadLine(i), cw, r, 0, 1, r / 12);
        this.bucket('cross', [c1, c2]);
      }
      for (let j = 0; j <= N; j++) {
        this.bucket('inter', groundPlane(roadLine(i), roadLine(j), r, r, 0, 1, 1));
      }
    }
  }

  // Бордюр/тротуар квартала + внутренняя площадка
  lotBase(cx, cz, inner = 'grass') {
    const g = new THREE.BoxGeometry(LOT, SIDEWALK_H, LOT);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * LOT / 3, uv.getY(i) * LOT / 3);
    g.translate(cx, SIDEWALK_H / 2, cz);
    this.bucket('side', g);
    if (inner) this.bucket(inner, groundPlane(cx, cz, LOT - 6, LOT - 6, SIDEWALK_H + 0.01, (LOT - 6) / 6, (LOT - 6) / 6));
  }

  building(x, z, w, d, h, matName, y0 = SIDEWALK_H, collide = true) {
    this.bucket(matName, wallsGeo(x, z, w, d, h, y0));
    this.bucket('roof', roofGeo(x, z, w, d, y0 + h));
    // парапет
    if (h > 8) this.bucket('roof', wallsGeo(x, z, w + 0.4, d + 0.4, 0.8, y0 + h));
    if (collide) this.addCollider(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
  }

  sign(text, x, y, z, ry = 0, w = 12, h = 3, bg = '#0d4fa8') {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: TX.signTexture(text, bg) }));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    this.props.add(m);
    return m;
  }

  poi(type, name, x, z, color, icon) {
    const p = { type, name, x, z, color, icon };
    this.pois.push(p);
    return p;
  }

  buildBlock(bx, bz) {
    const cx = blockCenter(bx), cz = blockCenter(bz);
    const d = this.district(bx, bz);
    const pal = (k) => 'f' + k;
    const front = cz + LOT / 2 - 3; // южная кромка тротуара (точка входа)

    switch (d) {
      case 'downtown': {
        this.lotBase(cx, cz, 'concrete');
        const n = randi(1, 2);
        if (n === 1) {
          this.building(cx, cz, rand(34, 48), rand(34, 48), rand(40, 90), pal(randi(0, 5)));
        } else {
          for (const s of [-1, 1]) this.building(cx + s * 14, cz + rand(-4, 4), 24, rand(30, 46), rand(30, 75), pal(randi(0, 5)));
        }
        break;
      }
      case 'midrise': {
        this.lotBase(cx, cz, 'concrete');
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          if (Math.random() < 0.15) { this.parkSpots.push([cx + sx * 14, cz + sz * 14]); continue; }
          this.building(cx + sx * 14, cz + sz * 14, rand(20, 25), rand(20, 25), rand(10, 28), pal(randi(0, 5)));
        }
        break;
      }
      case 'residential': {
        this.lotBase(cx, cz, 'grass');
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const hx = cx + sx * 14, hz = cz + sz * 13;
          const id = this.houses.length;
          const price = 25000 + randi(0, 10) * 2500 + (bx >= 7 ? 20000 : 0);
          const w = 13, dd = 11, h = randi(0, 2) ? 7 : 4;
          this.building(hx, hz, w, dd, h, 'h' + randi(0, 3));
          const roof = new THREE.ConeGeometry(Math.hypot(w, dd) / 2 + 0.5, 3.5, 4);
          roof.rotateY(Math.PI / 4);
          roof.scale(w / Math.hypot(w, dd) * 1.42, 1, dd / Math.hypot(w, dd) * 1.42);
          roof.translate(hx, SIDEWALK_H + h + 1.75, hz);
          this.bucket('houseRoof', roof);
          const ex = hx, ez = hz + sz * (dd / 2 + 2);
          // дверь
          const door = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), mat('#5a3a22'));
          door.position.set(hx, SIDEWALK_H + 1.2, hz + sz * (dd / 2 + 0.02));
          door.rotation.y = sz > 0 ? 0 : Math.PI;
          this.props.add(door);
          this.houses.push({ id, x: ex, z: ez, price, cls: bx >= 7 ? 'Премиум' : 'Эконом' });
          this.trees.push([cx + sx * 27, cz + sz * 27 * 0.2]);
        }
        break;
      }
      case 'industrial': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx - 8, cz - 6, 40, 30, rand(9, 14), 'brick');
        this.crates(cx + 18, cz + 18, 6);
        break;
      }
      case 'cityhall': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 10, 44, 26, 18, 'f4');
        for (let i = -2; i <= 2; i++) this.column(cx + i * 8, cz + 4.5, 14);
        this.bucket('roof', roofGeo(cx, cz + 4, 44, 6, SIDEWALK_H + 14));
        this.addCollider(cx - 22, cz - 23, cx + 22, cz + 7, 'bld');
        this.sign('МЭРИЯ', cx, SIDEWALK_H + 16, cz + 3.1, 0, 16, 2.5, '#8a6d1a');
        this.flag(cx, cz + 20);
        this.poi('cityhall', 'Мэрия', cx, cz + 10, '#ffd24d', 'М');
        break;
      }
      case 'bank': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 6, 38, 28, 22, 'f2');
        this.sign('БАНК', cx, SIDEWALK_H + 18, cz + 8.1, 0, 12, 3, '#1a7a3a');
        this.poi('bank', 'Банк', cx, cz + 11, '#3ddc84', '$');
        this.atm(cx + 22, front - 1);
        break;
      }
      case 'shop': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx, cz - 8, 30, 20, 6, 'f1');
        this.building(cx + 22, cz - 20, 12, 14, 20, 'f3');
        this.sign('24/7 МАГАЗИН', cx, SIDEWALK_H + 4.6, cz + 2.1, 0, 14, 2.5, '#c0392b');
        this.poi('shop', 'Магазин 24/7', cx, cz + 6, '#ff6b6b', '🛒');
        break;
      }
      case 'gas': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx - 14, cz - 16, 22, 14, 5, 'f1');
        this.sign('АЗС', cx - 14, SIDEWALK_H + 4, cz - 8.9, 0, 6, 2, '#e67e22');
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(26, 0.8, 16), new THREE.MeshLambertMaterial({ color: '#e8e8e8', emissive: '#fff8e0', emissiveIntensity: 0 }));
        canopy.position.set(cx + 6, SIDEWALK_H + 6, cz + 10);
        this.props.add(canopy);
        this.nightMats.push(canopy.material);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(26.2, 0.4, 16.2), mat('#e67e22'));
        stripe.position.set(cx + 6, SIDEWALK_H + 6.4, cz + 10); this.props.add(stripe);
        for (const px of [-1, 1]) for (const pz of [-1, 1]) this.column(cx + 6 + px * 11, cz + 10 + pz * 6, 6, 0.6, '#ddd');
        for (const px of [-5, 5]) {
          const pump = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.8, 0.8), mat('#c0392b'));
          pump.position.set(cx + 6 + px, SIDEWALK_H + 0.9, cz + 10); this.props.add(pump);
          this.addCollider(cx + 6 + px - 0.6, cz + 9.6, cx + 6 + px + 0.6, cz + 10.4, 'prop');
        }
        this.poi('gas', 'Заправка', cx + 6, cz + 14, '#ffa94d', '⛽');
        break;
      }
      case 'dealer': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 18, 44, 18, 9, 'f5');
        this.sign('АВТОСАЛОН', cx, SIDEWALK_H + 7.5, cz - 8.9, 0, 18, 2.6, '#222');
        const models = ['hatch', 'sedan', 'suv', 'muscle', 'sport'];
        models.forEach((m, i) => {
          const car = makeCar(m, CAR_COLORS[i * 2 % CAR_COLORS.length]);
          car.group.position.set(cx - 22 + i * 11, SIDEWALK_H, cz + 4);
          car.group.rotation.y = 0.5;
          this.props.add(car.group);
          this.addCollider(cx - 24 + i * 11, cz + 1.5, cx - 20 + i * 11, cz + 6.5, 'prop');
        });
        this.poi('dealer', 'Автосалон', cx, cz + 16, '#4dabf7', '🚗');
        break;
      }
      case 'school': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx - 8, cz - 10, 34, 22, 10, 'f4');
        this.sign('АВТОШКОЛА', cx - 8, SIDEWALK_H + 8, cz + 1.1, 0, 14, 2.4, '#2c7be5');
        // площадка с конусами
        for (let i = 0; i < 6; i++) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.8, 8), mat('#ff7f00'));
          cone.position.set(cx + 18, SIDEWALK_H + 0.4, cz - 20 + i * 6); this.props.add(cone);
        }
        this.poi('school', 'Автошкола', cx - 8, cz + 6, '#74c0fc', 'A');
        break;
      }
      case 'hospital': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 8, 46, 28, 24, 'f4');
        this.sign('БОЛЬНИЦА', cx, SIDEWALK_H + 20, cz + 6.1, 0, 16, 3, '#c0392b');
        const cross = new THREE.Mesh(new THREE.BoxGeometry(4, 1.2, 0.3), new THREE.MeshBasicMaterial({ color: '#e03131' }));
        cross.position.set(cx, SIDEWALK_H + 25.5, cz + 6.2); this.props.add(cross);
        const cross2 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 4, 0.3), cross.material);
        cross2.position.copy(cross.position); this.props.add(cross2);
        this.poi('hospital', 'Больница', cx, cz + 10, '#ff8787', '✚');
        break;
      }
      case 'park': {
        this.lotBase(cx, cz, 'grass');
        for (let i = 0; i < 18; i++) this.trees.push([cx + rand(-26, 26), cz + rand(-26, 26)]);
        const f = new THREE.Mesh(new THREE.CylinderGeometry(5, 5.5, 0.8, 20), mat('#9a9a9a'));
        f.position.set(cx, SIDEWALK_H + 0.4, cz); this.props.add(f);
        const w = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 0.1, 20), new THREE.MeshLambertMaterial({ color: '#3a8fd0', emissive: '#103050' }));
        w.position.set(cx, SIDEWALK_H + 0.75, cz); this.props.add(w);
        const s = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 3, 8), mat('#bbb'));
        s.position.set(cx, SIDEWALK_H + 1.5, cz); this.props.add(s);
        this.addCollider(cx - 5, cz - 5, cx + 5, cz + 5, 'prop');
        for (const a of [0, 1, 2, 3]) this.bench(cx + Math.cos(a * Math.PI / 2) * 9, cz + Math.sin(a * Math.PI / 2) * 9, a * Math.PI / 2);
        this.poi('park', 'Центральный парк', cx, cz, '#69db7c', '🌳');
        break;
      }
      case 'police': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx, cz - 10, 40, 24, 14, 'f2');
        this.sign('ПОЛИЦИЯ', cx, SIDEWALK_H + 11, cz + 2.1, 0, 14, 2.6, '#1c3d8f');
        const pc = makeCar('police', '#1b1b1b');
        pc.group.position.set(cx - 12, SIDEWALK_H, cz + 14); pc.group.rotation.y = Math.PI / 2;
        this.props.add(pc.group);
        this.addCollider(cx - 14.5, cz + 13, cx - 9.5, cz + 15, 'prop');
        this.poi('police', 'Полиция', cx, cz + 6, '#4c6ef5', '★');
        break;
      }
      case 'station': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 16, 56, 22, 12, 'f1');
        this.sign('ВОКЗАЛ', cx, SIDEWALK_H + 10, cz - 4.9, 0, 14, 2.6, '#5c3d1a');
        for (let i = -3; i <= 3; i++) this.column(cx + i * 8, cz - 2, 7, 0.5, '#eee');
        this.bucket('roof', roofGeo(cx, cz - 2.5, 56, 6, SIDEWALK_H + 7));
        this.bench(cx - 10, cz + 8, Math.PI); this.bench(cx + 10, cz + 8, Math.PI);
        for (let i = 0; i < 4; i++) this.trees.push([cx - 25 + i * 16.6, cz + 24]);
        this.poi('station', 'Вокзал (спавн)', cx, cz + 4, '#fff', 'S');
        this.spawn = { x: cx, z: cz + 12 };
        this.poi('rent', 'Аренда скутеров', cx + 22, cz + 14, '#ffd43b', '🛵');
        break;
      }
      case 'warehouse': {
        this.lotBase(cx, cz, 'concrete');
        this.hangar(cx - 10, cz - 10, 36, 28, 12);
        this.sign('СКЛАД • ГРУЗЧИК', cx - 10, SIDEWALK_H + 7, cz + 4.1, 0, 16, 2.5, '#495057');
        this.crates(cx + 18, cz - 18, 8);
        const truck = makeCar('van', '#ffffff');
        truck.group.position.set(cx + 16, SIDEWALK_H, cz + 16); truck.group.rotation.y = Math.PI / 2;
        this.props.add(truck.group);
        this.addCollider(cx + 13, cz + 14.8, cx + 19, cz + 17.2, 'prop');
        this.poi('loader', 'Работа: Грузчик', cx - 10, cz + 9, '#ffa94d', '📦');
        this.loaderPick = { x: cx + 18, z: cz - 13 };
        this.loaderDrop = { x: cx + 16, z: cz + 12 };
        break;
      }
      case 'mine': {
        this.lotBase(cx, cz, 'dirt');
        this.building(cx - 22, cz - 22, 14, 12, 5, 'brick');
        this.sign('ШАХТА', cx - 22, SIDEWALK_H + 4, cz - 15.9, 0, 8, 2, '#6b4f2a');
        const rockMat = new THREE.MeshLambertMaterial({ color: '#7a7067', flatShading: true });
        const oreMat = new THREE.MeshLambertMaterial({ color: '#c9a24a', emissive: '#3a2a00', flatShading: true });
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          const x = cx + 6 + Math.cos(a) * 16, z = cz + Math.sin(a) * 16;
          const r = new THREE.Mesh(new THREE.DodecahedronGeometry(rand(1.8, 2.6), 0), i % 2 ? oreMat : rockMat);
          r.position.set(x, SIDEWALK_H + 1, z); r.rotation.set(rand(0, 3), rand(0, 3), 0);
          this.props.add(r);
          this.addCollider(x - 1.5, z - 1.5, x + 1.5, z + 1.5, 'prop');
          this.minerRocks.push({ x: x + Math.cos(a) * -3.2, z: z + Math.sin(a) * -3.2, mesh: r });
        }
        const cart = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.4, 3.6), mat('#5a4a3a'));
        cart.position.set(cx - 18, SIDEWALK_H + 0.9, cz + 16); this.props.add(cart);
        this.addCollider(cx - 19.3, cz + 14.2, cx - 16.7, cz + 17.8, 'prop');
        this.mineDrop = { x: cx - 18, z: cz + 20 };
        this.poi('miner', 'Работа: Шахтёр', cx - 22, cz - 12, '#adb5bd', '⛏');
        break;
      }
      case 'taxi': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx, cz - 18, 40, 16, 8, 'f3');
        this.sign('ТАКСОПАРК', cx, SIDEWALK_H + 6.5, cz - 9.9, 0, 14, 2.4, '#e0b000');
        for (let i = 0; i < 4; i++) {
          const t = makeCar('taxi', '#f5c518');
          t.group.position.set(cx - 18 + i * 6, SIDEWALK_H, cz + 2); this.props.add(t.group);
          this.addCollider(cx - 19 + i * 6, cz - 0.3, cx - 17 + i * 6, cz + 4.3, 'prop');
        }
        this.poi('taxi', 'Работа: Таксист', cx, cz + 12, '#ffd43b', '🚕');
        this.taxiSpawn = { x: cx + 10, z: cz + 20, ry: Math.PI / 2 };
        break;
      }
      case 'delivery': {
        this.lotBase(cx, cz, 'concrete');
        this.hangar(cx, cz - 12, 40, 24, 10);
        this.sign('ДОСТАВКА', cx, SIDEWALK_H + 5.6, cz + 0.1, 0, 14, 2.4, '#e8590c');
        this.poi('courier', 'Работа: Доставщик', cx, cz + 6, '#ff922b', '🚚');
        this.vanSpawn = { x: cx + 14, z: cz + 20, ry: Math.PI / 2 };
        break;
      }
      default:
        this.lotBase(cx, cz, 'grass');
    }
  }

  column(x, z, h, r = 0.6, color = '#e9e4d8') {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), mat(color));
    c.position.set(x, SIDEWALK_H + h / 2, z);
    this.props.add(c);
    this.addCollider(x - r, z - r, x + r, z + r, 'prop');
  }

  bench(x, z, ry) {
    const g = new THREE.Group();
    const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 0.6), mat('#8b5a2b'));
    seat.position.y = 0.5; g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.5, 0.1), mat('#8b5a2b'));
    back.position.set(0, 0.8, -0.3); g.add(back);
    for (const sx of [-0.9, 0.9]) {
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.5, 0.5), mat('#333'));
      l.position.set(sx, 0.25, 0); g.add(l);
    }
    g.position.set(x, SIDEWALK_H, z);
    g.rotation.y = ry;
    this.props.add(g);
  }

  flag(x, z) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 12, 6), mat('#ccc'));
    pole.position.set(x, SIDEWALK_H + 6, z); this.props.add(pole);
    const cols = ['#ffffff', '#1c5fd6', '#d62828'];
    cols.forEach((c, i) => {
      const f = new THREE.Mesh(new THREE.BoxGeometry(3, 0.6, 0.05), mat(c));
      f.position.set(x + 1.55, SIDEWALK_H + 11.4 - i * 0.6, z); this.props.add(f);
    });
  }

  atm(x, z) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.8), new THREE.MeshLambertMaterial({ color: '#1a7a3a', emissive: '#0a3a1a' }));
    a.position.set(x, SIDEWALK_H + 1, z); this.props.add(a);
    this.addCollider(x - 0.5, z - 0.4, x + 0.5, z + 0.4, 'prop');
    this.poi('atm', 'Банкомат', x, z + 1.4, '#3ddc84', '$');
  }

  crates(x, z, n) {
    const m = mat('#a0743c');
    for (let i = 0; i < n; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), m);
      c.position.set(x + (i % 3) * 1.7 - 1.7, SIDEWALK_H + 0.8 + Math.floor(i / 6) * 1.6, z + (Math.floor(i / 3) % 2) * 1.7);
      this.props.add(c);
    }
    this.addCollider(x - 2.6, z - 0.9, x + 2.6, z + 2.6, 'prop');
  }

  hangar(x, z, w, d, h) {
    this.bucket('hangar', wallsGeo(x, z, w, d, h * 0.7, SIDEWALK_H));
    const roof = new THREE.CylinderGeometry(w / 2, w / 2, d, 16, 1, false, -Math.PI / 2, Math.PI);
    roof.rotateX(Math.PI / 2);
    roof.scale(1, 0.35, 1);
    roof.translate(x, SIDEWALK_H + h * 0.7, z);
    this.bucket('metal', roof);
    this.addCollider(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.4, h * 0.55), mat('#4a4f55'));
    door.position.set(x, SIDEWALK_H + h * 0.275, z + d / 2 + 0.05); this.props.add(door);
  }

  buildLamps() {
    const pts = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const cx = blockCenter(i), cz = blockCenter(j);
      const o = LOT / 2 - 1;
      pts.push([cx - o, cz - o], [cx + o, cz - o], [cx - o, cz + o], [cx + o, cz + o]);
    }
    const poleG = new THREE.CylinderGeometry(0.12, 0.15, 7, 6); poleG.translate(0, 3.5 + SIDEWALK_H, 0);
    const headG = new THREE.BoxGeometry(0.6, 0.25, 0.6); headG.translate(0, 7.1 + SIDEWALK_H, 0);
    const poles = new THREE.InstancedMesh(poleG, mat('#3a3f44'), pts.length);
    this.lampMat = new THREE.MeshLambertMaterial({ color: '#fff6d0', emissive: '#ffd98a', emissiveIntensity: 0 });
    const heads = new THREE.InstancedMesh(headG, this.lampMat, pts.length);
    const m = new THREE.Matrix4();
    pts.forEach(([x, z], i) => {
      m.makeTranslation(x, 0, z);
      poles.setMatrixAt(i, m); heads.setMatrixAt(i, m);
      this.addCollider(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'prop');
    });
    this.scene.add(poles, heads);
    this.lamps = pts;
  }

  buildTrees() {
    // деревья по краям тротуаров в жилых/средних районах
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const d = this.district(i, j);
      if (d === 'residential' || d === 'midrise') {
        const cx = blockCenter(i), cz = blockCenter(j);
        for (let k = -1; k <= 1; k++) this.trees.push([cx + k * 18, cz + LOT / 2 - 1.5]);
      }
    }
    // лес за городом
    for (let i = 0; i < 260; i++) {
      const a = Math.random() * Math.PI * 2, r = HALF + rand(25, 200);
      this.trees.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const count = this.trees.length;
    const trunkG = new THREE.CylinderGeometry(0.25, 0.35, 3, 6); trunkG.translate(0, 1.5, 0);
    const leafG = new THREE.IcosahedronGeometry(2.2, 0); leafG.translate(0, 4.5, 0);
    const trunks = new THREE.InstancedMesh(trunkG, mat('#5b4026'), count);
    const leaves = new THREE.InstancedMesh(leafG, new THREE.MeshLambertMaterial({ color: '#3f7f34', flatShading: true }), count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    this.trees.forEach(([x, z], i) => {
      const sc = rand(0.8, 1.4);
      const y = this.groundY(x, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(0, 6));
      m.compose(p.set(x, y, z), q, s.set(sc, sc, sc));
      trunks.setMatrixAt(i, m); leaves.setMatrixAt(i, m);
      if (Math.abs(x) < HALF + 10 && Math.abs(z) < HALF + 10) this.addCollider(x - 0.35, z - 0.35, x + 0.35, z + 0.35, 'prop');
    });
    leaves.castShadow = true;
    this.scene.add(trunks, leaves);
  }

  buildHills() {
    const m = new THREE.MeshLambertMaterial({ color: '#58744a', flatShading: true });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2;
      const r = HALF + rand(320, 480);
      const h = new THREE.Mesh(new THREE.ConeGeometry(rand(100, 180), rand(60, 140), 7), m);
      h.position.set(Math.cos(a) * r, 20, Math.sin(a) * r);
      this.scene.add(h);
    }
  }

  flushBuckets() {
    for (const [name, list] of Object.entries(this.buckets)) {
      const mesh = new THREE.Mesh(mergeGeos(list), this.mats[name]);
      mesh.receiveShadow = true;
      if (name.startsWith('f') || name.startsWith('h') || name === 'brick') mesh.castShadow = true;
      this.scene.add(mesh);
    }
    this.buckets = {};
  }

  setNight(k) {
    for (const m of this.nightMats) m.emissiveIntensity = k * 0.9;
    if (this.lampMat) this.lampMat.emissiveIntensity = k * 1.5;
  }

  // Предрендер миникарты
  buildMinimap() {
    const S = 1024, scale = S / (HALF * 2 + 120);
    this.mapScale = scale;
    this.mapSize = S;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const P = (v) => (v + HALF + 60) * scale;
    g.fillStyle = '#4a6b3a'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#2d2f33';
    for (let i = 0; i <= N; i++) {
      g.fillRect(P(roadLine(i) - ROAD / 2), P(-HALF - 7), ROAD * scale, (HALF * 2 + 14) * scale);
      g.fillRect(P(-HALF - 7), P(roadLine(i) - ROAD / 2), (HALF * 2 + 14) * scale, ROAD * scale);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const d = this.district(i, j);
      g.fillStyle = d === 'residential' || d === 'park' ? '#6f9a52' : d === 'mine' ? '#8a7356' : '#9d9a92';
      g.fillRect(P(blockCenter(i) - LOT / 2), P(blockCenter(j) - LOT / 2), LOT * scale, LOT * scale);
    }
    g.fillStyle = '#5d636b';
    for (const c2 of this.colliders) {
      if (c2.tag !== 'bld') continue;
      g.fillRect(P(c2.minX), P(c2.minZ), (c2.maxX - c2.minX) * scale, (c2.maxZ - c2.minZ) * scale);
    }
    this.mapCanvas = c;
    this.toMap = (x) => (x + HALF + 60) * scale;
  }

  // ----- Навигация для трафика -----
  nodePos(i, j) { return [roadLine(i), roadLine(j)]; }
}

const POI_BLOCKS = {
  '4,4': 'cityhall',
  '5,4': 'bank',
  '3,5': 'shop',
  '7,2': 'shop',
  '5,6': 'gas',
  '2,6': 'gas',
  '6,5': 'dealer',
  '3,4': 'school',
  '5,5': 'hospital',
  '4,5': 'park',
  '6,4': 'police',
  '4,6': 'station',
  '1,8': 'warehouse',
  '8,1': 'mine',
  '6,7': 'taxi',
  '2,2': 'delivery',
};
