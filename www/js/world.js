// Генерация города: дороги, кварталы, здания, точки интереса, коллизии и карта.
import * as THREE from '../lib/three.module.min.js';
import * as TX from './textures.js';
import { mat, makeCar, CAR_COLORS } from './models.js';
import { A, propParts } from './assets.js';
import { lampMaterials, lightModel } from './props.js';
import { mergeVertices } from '../lib/addons/utils/BufferGeometryUtils.js';

function smoothIco(r, d) {
  const g = new THREE.IcosahedronGeometry(r, d);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  return mergeVertices(g);
}
import { G, rand, randi, pick } from './state.js';
import { N, LOT, ROAD, CELL, HALF, SIDEWALK_H, roadLine } from './citygrid.js';
import { Traffic, phaseOf } from './traffic.js';

// Размеры встроенного города — в citygrid.js (здесь ради тех, кто брал их отсюда)
export { N, LOT, ROAD, CELL, HALF, SIDEWALK_H, roadLine, blockCenter } from './citygrid.js';

// The western and northern routes share coordinates with the map and physics.
const coast = z => -HALF - 21 - 4 * Math.sin(z / 53) - 2 * Math.cos(z / 24);
const shore = z => -HALF - 43 - 4 * Math.cos(z / 64) - 3 * Math.sin(z / 31);
const canyon = t => -HALF - 30 - 10 * Math.sin(t / 62) - 5 * Math.sin(t / 32);
const routes = [{ at: coast, north: false }, { at: canyon, north: true }];
const exits = [-HALF, -312, 0, 312, HALF];
const piers = [-312, 0, 312];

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
function wallsGeo(x, z, w, d, h, y0 = 0, floorH = 3.5, vOff = 0, uScale = 16, vScale = floorH * 4) {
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
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * len) / uScale, (uv.getY(i) * h + vOff) / vScale);
    g.rotateY(ry);
    g.translate(x + ox, y0 + h / 2, z + oz);
    parts.push(g);
  }
  return parts;
}

// Полоса дороги шириной ROAD вдоль Z (или вдоль X при horiz). Текстура: 14 м поперёк, 28 м вдоль
function roadGeo(cx, cz, len, horiz, vPer = 28, uRep = 1) {
  const g = new THREE.PlaneGeometry(ROAD, len);
  g.rotateX(-Math.PI / 2);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uRep, (uv.getY(i) * len) / vPer);
  if (horiz) g.rotateY(Math.PI / 2);
  g.translate(cx, 0, cz);
  return g;
}

function boxGeo(x, y, z, w, h, d) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * Math.max(w, d) / 8, uv.getY(i) * 0.1);
  g.translate(x, y, z);
  return g;
}

// --- текстуры вокзала ---
function cvs(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function ctex(c, rep = false) { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
function trainTexture(emissive = false) {
  const [c, g] = cvs(512, 128);
  g.fillStyle = emissive ? '#000' : '#e9ecef'; g.fillRect(0, 0, 512, 128);
  if (!emissive) { g.fillStyle = '#b3121c'; g.fillRect(0, 86, 512, 16); g.fillStyle = '#2b2f36'; g.fillRect(0, 108, 512, 20); }
  for (let i = 0; i < 9; i++) { g.fillStyle = emissive ? '#ffe2a0' : '#26323f'; g.fillRect(18 + i * 54, 30, 40, 38); }
  if (!emissive) { g.fillStyle = '#596270'; g.fillRect(250, 24, 14, 80); }
  return ctex(c);
}
function flowerTexture() {
  const [c, g] = cvs(128, 64);
  g.fillStyle = '#3d6b2c'; g.fillRect(0, 0, 128, 64);
  const cols = ['#ff4d6d', '#ffd166', '#f8f9fa', '#c77dff', '#ff8c42'];
  for (let i = 0; i < 260; i++) { g.fillStyle = cols[i % cols.length]; g.beginPath(); g.arc(Math.random() * 128, Math.random() * 64, 1.4 + Math.random() * 1.6, 0, 6.3); g.fill(); }
  return ctex(c, true);
}
function departureBoard() {
  const [c, g] = cvs(512, 200);
  g.fillStyle = '#0b0f17'; g.fillRect(0, 0, 512, 200);
  g.fillStyle = '#ffd166'; g.font = 'bold 26px Arial'; g.fillText('ОТПРАВЛЕНИЕ', 16, 34);
  g.font = 'bold 20px monospace';
  const rows = [['08:15', 'Северогорск', '1'], ['09:40', 'Приморск', '2'], ['11:05', 'Озёрный', '1'], ['13:30', 'Каменск', '2'], ['16:20', 'Вексор-Хиллз', '1']];
  rows.forEach(([t, d, p], i) => { g.fillStyle = i % 2 ? '#9ad1ff' : '#e9f5ff'; g.fillText(t, 16, 70 + i * 26); g.fillText(d, 110, 70 + i * 26); g.fillText('путь ' + p, 400, 70 + i * 26); });
  return ctex(c);
}
function clockFace() {
  const [c, g] = cvs(256, 256);
  const tex = ctex(c);
  let last = -1;
  const draw = (minutes) => {
    const m = Math.floor(minutes) % 720;
    if (m === last) return;
    last = m;
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = '#f8f4ea'; g.beginPath(); g.arc(128, 128, 124, 0, 6.3); g.fill();
    g.lineWidth = 8; g.strokeStyle = '#3a2a18'; g.stroke();
    g.fillStyle = '#2a2a2a';
    for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; g.fillRect(128 + Math.sin(a) * 100 - 4, 128 - Math.cos(a) * 100 - 4, 8, 8); }
    const hand = (a, len, w) => { g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.sin(a) * len, 128 - Math.cos(a) * len); g.stroke(); };
    g.strokeStyle = '#111';
    hand((m / 720) * Math.PI * 2, 58, 10);
    hand(((m % 60) / 60) * Math.PI * 2, 92, 6);
    tex.needsUpdate = true;
  };
  draw(480);
  return { tex, draw };
}

// Граффити (запасной вариант, если нет текстуры)
function grafCanvas(k) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  const cols = [['#40c057', '#0b3d12'], ['#fab005', '#5c2b00'], ['#be4bdb', '#2b0a3d'], ['#339af0', '#08223d']][k % 4];
  const words = ['NORTH', 'STREET', 'SOUTH', 'CRIME'];
  g.lineJoin = 'round';
  g.font = 'italic 900 120px Impact, sans-serif';
  g.textAlign = 'center';
  g.save(); g.translate(256, 150); g.rotate(-0.08);
  g.lineWidth = 22; g.strokeStyle = cols[1]; g.strokeText(words[k % 4], 0, 0);
  g.fillStyle = cols[0]; g.fillText(words[k % 4], 0, 0);
  g.lineWidth = 4; g.strokeStyle = '#ffffff'; g.strokeText(words[k % 4], 0, 0);
  g.restore();
  for (let i = 0; i < 30; i++) { g.fillStyle = cols[0]; g.fillRect(60 + Math.random() * 390, 170 + Math.random() * 60, 3, Math.random() * 30); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Камень: икосаэдр с шумовым смещением вершин
function rockGeo(r) {
  const g = smoothIco(r, 3);
  const pos = g.attributes.position;
  const ph = Math.random() * 10;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = 1 + 0.16 * Math.sin(v.x * 2.1 + ph) * Math.cos(v.z * 1.7 + ph) + 0.07 * Math.sin(v.y * 5 + v.x * 3);
    v.multiplyScalar(n);
    if (v.y < 0) v.y *= 0.4;
    v.y *= 0.75;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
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
    this.parkSlots = [];
    this.nightMats = [];     // материалы, которые светятся ночью
    this.minerRocks = [];
    this.burnSpots = [];
    this.lampMat = null;
    this.buckets = {};       // материал -> список геометрий
    this.mats = {};
    this.trees = [];
    this.lamps = [];
    this.props = new THREE.Group();
    scene.add(this.props);
    this.build();
  }

  // геометрия группируется по материалу и по чанку карты (для отсечения по видимости)
  bucket(name, geo) {
    const CH = (N * CELL) / 4;
    for (const g of Array.isArray(geo) ? geo : [geo]) {
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox;
      const ci = Math.max(0, Math.min(3, Math.floor(((b.min.x + b.max.x) / 2 + HALF) / CH)));
      const cj = Math.max(0, Math.min(3, Math.floor(((b.min.z + b.max.z) / 2 + HALF) / CH)));
      const key = name + '@' + ci + ',' + cj;
      (this.buckets[key] || (this.buckets[key] = [])).push(g);
    }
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
    if (x < -HALF - 30) {
      const onPier = piers.some(p => Math.abs(z - p) <= 4.8 - r);
      const edge = onPier ? -lim + r : shore(z) + r;
      if (x < edge) { x = edge; hit = true; }
    }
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

  isOnRoad(x, z) {
    if (Math.abs(x) < HALF + 7 && Math.abs(z) < HALF + 7) return this.groundY(x, z) === 0;
    return routes.some(({ at, north }) => {
      const t = north ? -x : z, u = north ? z : x;
      return (Math.abs(t) <= HALF && Math.abs(u - at(t)) <= 5) ||
        (u <= -HALF && exits.some(e => Math.abs(t - e) <= 5 && u >= at(e)));
    });
  }

  district(bx, bz) {
    const key = bx + ',' + bz;
    if (POI_BLOCKS[key]) return POI_BLOCKS[key];
    if (bx >= 6 && bx <= 9 && bz >= 6 && bz <= 9) return 'downtown';
    if (bx >= 4 && bx <= 11 && bz >= 4 && bz <= 11) return (bx + bz) % 5 === 0 ? 'downtown' : 'midrise';
    if ((bx <= 3 && bz >= 11) || (bx >= 12 && bz <= 4)) return 'industrial';
    if (bx >= 12 && bz >= 12) return 'villa';
    if ((bx * 7 + bz * 3) % 11 === 0) return 'park2';
    return 'residential';
  }

  build() {
    this.makeMaterials();
    this.buildGround();
    this.buildRoads();
    for (let bx = 0; bx < N; bx++)
      for (let bz = 0; bz < N; bz++) this.buildBlock(bx, bz);
    this.buildLamps();
    this.buildTrees();
    this.buildOutskirts();
    this.buildHills();
    this.buildLandmark();
    this.flushBuckets();
    this.buildProps();
    this.sidewalkAtms();
    this.buildMinimap();
  }

  makeMaterials() {
    const T = A.tex;
    const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, ...o });
    const facade = (name, o = {}) => {
      const m = std({ map: T[name], emissiveMap: T[name + '_e'], emissive: '#ffe2b0', emissiveIntensity: 0, roughness: 0.8, ...o });
      this.nightMats.push(m);
      return m;
    };
    this.mats.f0 = facade('facade0', { roughness: 0.3, metalness: 0.35 });
    this.mats.f1 = facade('facade1');
    this.mats.f2 = facade('facade2');
    this.mats.f3 = facade('facade3', { roughness: 0.4, metalness: 0.25 });
    this.mats.f4 = facade('facade4');
    this.mats.f5 = facade('facade5', { roughness: 0.6 });
    this.mats.h0 = facade('house0');
    this.mats.h1 = facade('house1');
    this.mats.h2 = facade('house2');
    this.mats.h3 = facade('house0', { color: '#e8d8c8' });
    this.mats.store = facade('store', { roughness: 0.45 });
    this.mats.brick = facade('facade1', { color: '#d8c8c0' });
    this.mats.roof = std({ map: T.roof, roughness: 0.95 });
    this.mats.cornice = std({ map: T.concrete, color: '#e2ddd2', roughness: 0.85 });
    this.mats.houseRoof = std({ map: T.roof, color: '#b0584a', roughness: 0.8, flatShading: true });
    this.mats.road = std({ map: T.asphalt, normalMap: T.asphalt_n, roughness: 0.92 });
    this.mats.inter = std({ map: T.asphalt_plain, normalMap: T.asphalt_n, roughness: 0.92 });
    this.mats.cross = std({ map: T.crosswalk, normalMap: T.asphalt_n, roughness: 0.9 });
    this.mats.side = std({ map: T.sidewalk, normalMap: T.sidewalk_n, roughness: 0.88 });
    this.mats.grass = std({ map: T.grass, roughness: 1 });
    this.mats.dirt = std({ map: T.dirt, roughness: 1 });
    this.mats.concrete = std({ map: T.concrete, roughness: 0.9 });
    this.mats.plaza = std({ map: T.sidewalk, normalMap: T.sidewalk_n, color: '#efe6d6', roughness: 0.8 });
    this.mats.court = std({ color: '#277d80', roughness: 0.85 });
    this.mats.clay = std({ color: '#bc573d', roughness: 0.85 });
    this.mats.metal = std({ color: '#9aa2a8', roughness: 0.45, metalness: 0.7 });
    this.mats.parkLine = std({ color: '#e8e8e0', roughness: 0.7 });
    this.mats.hangar = std({ color: '#7d8a94', roughness: 0.6, metalness: 0.4 });
    // вокзал
    this.mats.stWall = facade('facade2', { color: '#f3e6cc' });
    this.mats.stStone = std({ map: T.concrete, color: '#eadcc0', roughness: 0.75 });
    this.mats.stGlass = std({ color: '#7fb2d6', roughness: 0.12, metalness: 0.6, emissive: '#ffd9a0', emissiveIntensity: 0 });
    this.nightMats.push(this.mats.stGlass);
    this.mats.sleeper = std({ color: '#5a4636', roughness: 1 });
    this.mats.ballast = std({ map: T.dirt, color: '#8a8580', roughness: 1 });
    this.mats.platform = std({ map: T.concrete, color: '#cfcac2', roughness: 0.85 });
    this.mats.yellowLine = std({ color: '#f2c200', roughness: 0.6 });
    this.mats.train = std({ map: trainTexture(), roughness: 0.35, metalness: 0.3, emissive: '#ffe2a8', emissiveMap: trainTexture(true), emissiveIntensity: 0 });
    this.nightMats.push(this.mats.train);
    this.mats.trainRoof = std({ color: '#9aa0a6', roughness: 0.4, metalness: 0.6 });
    this.mats.water = std({ color: '#3d8fc4', roughness: 0.08, metalness: 0.2, emissive: '#0b3550', emissiveIntensity: 0.4 });
    this.mats.flowers = std({ map: flowerTexture(), roughness: 0.9 });
    this.propInst = {};
    this.pointLights = [];
  }

  // Отложенная расстановка пропа из props.glb (InstancedMesh)
  prop(name, x, y, z, ry = 0, s = 1, collide = 0) {
    (this.propInst[name] || (this.propInst[name] = [])).push([x, y, z, ry, s]);
    if (collide) this.addCollider(x - collide, z - collide, x + collide, z + collide, 'prop');
  }

  buildGround() {
    const g = new THREE.PlaneGeometry(4000, 4000, 64, 64);
    g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 400, uv.getY(i) * 400);
    const m = new THREE.Mesh(g, this.mats.grass);
    m.position.y = -0.12;
    m.receiveShadow = true;
    this.scene.add(m);
  }

  buildRoads() {
    const r = ROAD;
    const cw = 4; // пешеходный переход
    for (let i = 0; i <= N; i++) {
      for (let j = 0; j < N; j++) {
        const a = roadLine(j) + r / 2, b = roadLine(j + 1) - r / 2;
        const len = b - a - cw * 2, mid = (a + b) / 2;
        // вдоль Z (x = const) и вдоль X (z = const)
        this.bucket('road', roadGeo(roadLine(i), mid, len, false));
        this.bucket('road', roadGeo(mid, roadLine(i), len, true));
        for (const c of [a + cw / 2, b - cw / 2]) {
          this.bucket('cross', roadGeo(roadLine(i), c, cw, false, 4, 2));
          this.bucket('cross', roadGeo(c, roadLine(i), cw, true, 4, 2));
        }
      }
      for (let j = 0; j <= N; j++) {
        this.bucket('inter', groundPlane(roadLine(i), roadLine(j), r, r, 0, 1, 1));
      }
    }
    // кольцевая дорога вокруг города продолжается в лес
  }

  // Бордюр/тротуар квартала + внутренняя площадка
  lotBase(cx, cz, inner = 'grass') {
    const g = new THREE.BoxGeometry(LOT, SIDEWALK_H, LOT);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * LOT / 4, uv.getY(i) * LOT / 4);
    g.translate(cx, SIDEWALK_H / 2, cz);
    this.bucket('side', g);
    const rep = inner === 'grass' || inner === 'dirt' ? 8 : inner === 'concrete' ? 8 : 4;
    if (inner) this.bucket(inner, groundPlane(cx, cz, LOT - 6, LOT - 6, SIDEWALK_H + 0.01, (LOT - 6) / rep, (LOT - 6) / rep));
    this.streetProps(cx, cz);
  }

  building(x, z, w, d, h, matName, y0 = SIDEWALK_H, collide = true, opts = {}) {
    const isHouse = matName[0] === 'h';
    const store = opts.store ?? (!isHouse && matName !== 'brick' && h > 9 && Math.random() < 0.7);
    if (store) {
      const sh = 4.5;
      this.bucket('store', wallsGeo(x, z, w, d, sh, y0, 3.5, 0, 16, sh));
      this.bucket(matName, wallsGeo(x, z, w, d, h - sh, y0 + sh, 3.5, sh));
      // карниз над витринами
      this.bucket('cornice', boxGeo(x, y0 + sh, z, w + 0.5, 0.35, d + 0.5));
    } else {
      this.bucket(matName, wallsGeo(x, z, w, d, h, y0));
    }
    if (!isHouse) {
      // Дополнительная архитектурная геометрия фасадов, объединяемая в общие батчи.
      const floors = Math.max(2, Math.floor(h / 4.2));
      const facadeY = y0 + (store ? 4.5 : 0);
      const facadeH = h - (store ? 4.5 : 0);
      const pilasterCount = Math.max(2, Math.floor(w / 9));
      for (let i = 0; i <= pilasterCount; i++) {
        const px = x - w / 2 + (w * i / pilasterCount);
        this.bucket('cornice', boxGeo(px, facadeY + facadeH / 2, z + d / 2 + 0.045, 0.16, facadeH, 0.10));
        this.bucket('cornice', boxGeo(px, facadeY + facadeH / 2, z - d / 2 - 0.045, 0.16, facadeH, 0.10));
      }
      for (let floor = 1; floor < floors; floor++) {
        const yy = facadeY + facadeH * floor / floors;
        this.bucket('cornice', boxGeo(x, yy, z + d / 2 + 0.06, w + 0.12, 0.10, 0.12));
        this.bucket('cornice', boxGeo(x, yy, z - d / 2 - 0.06, w + 0.12, 0.10, 0.12));
      }
      if (h >= 12 && h <= 34 && w >= 18 && Math.random() < 0.42) {
        const count = Math.max(2, Math.floor(w / 8));
        const yy = facadeY + facadeH * 0.58;
        for (let i = 0; i < count; i++) {
          const bx = x - w / 2 + (i + 0.5) * w / count;
          this.bucket('cornice', boxGeo(bx, yy, z + d / 2 + 0.48, w / count * 0.72, 0.12, 0.95));
          this.bucket('metal', boxGeo(bx, yy + 0.48, z + d / 2 + 0.88, w / count * 0.72, 0.72, 0.045));
        }
      }
      // верхний карниз/парапет
      this.bucket('cornice', boxGeo(x, y0 + h + 0.2, z, w + 0.5, 0.5, d + 0.5));
      this.bucket('roof', roofGeo(x, z, w - 0.2, d - 0.2, y0 + h + 0.46));
      if (h > 12 && !opts.bare) {
        // техника на крыше
        const ry = Math.random() < 0.5 ? 0 : Math.PI / 2;
        const n = randi(1, 3);
        for (let i = 0; i < n; i++) this.prop('acunit', x + rand(-w / 3, w / 3), y0 + h + 0.45, z + rand(-d / 3, d / 3), ry);
        if (Math.random() < 0.45) this.prop('watertank', x + rand(-w / 4, w / 4), y0 + h + 0.45, z + rand(-d / 4, d / 4), 0, 1);
      }
    } else {
      this.bucket('roof', roofGeo(x, z, w, d, y0 + h));
    }
    if (collide) this.addCollider(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
  }

  // Уличные объекты вдоль тротуара квартала: фонари, урны, гидранты, скамейки
  streetProps(cx, cz) {
    const o = LOT / 2 - 0.75;
    const edges = [[0, o, Math.PI], [0, -o, 0], [o, 0, -Math.PI / 2], [-o, 0, Math.PI / 2]];
    for (const [ex, ez, ry] of edges) {
      for (const t of [-20, 20]) {
        const x = cx + (ex ? ex : t), z = cz + (ez ? ez : t);
        this.prop('streetlight', x, SIDEWALK_H, z, ry, 1, 0.2);
        this.lamps.push([x, z, ry]);
      }
      const t2 = rand(-12, 12);
      const k = Math.random();
      const x = cx + (ex ? ex : t2), z = cz + (ez ? ez : t2);
      if (k < 0.35) this.prop('trashbin', x, SIDEWALK_H, z, ry, 1, 0.3);
      else if (k < 0.55) this.prop('hydrant', x, SIDEWALK_H, z, ry, 1, 0.2);
    }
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
          const w = rand(34, 48), d = rand(34, 48), h = rand(40, 90), m = pal(randi(0, 5));
          this.building(cx, cz, w, d, h, m);
          // ступенчатая башня
          if (h > 55) {
            const h2 = rand(15, 35);
            this.building(cx, cz, w * 0.66, d * 0.66, h2, Math.random() < 0.5 ? m : pal(randi(0, 5)), SIDEWALK_H + h + 0.46, false, { store: false });
            this.antenna(cx + rand(-3, 3), SIDEWALK_H + h + h2 + 0.9, cz + rand(-3, 3), rand(8, 18));
          }
        } else {
          for (const s of [-1, 1]) this.building(cx + s * 14, cz + rand(-4, 4), 24, rand(30, 46), rand(30, 75), pal(randi(0, 5)));
        }
        break;
      }
      case 'midrise': {
        this.lotBase(cx, cz, 'concrete');
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          if (Math.random() < 0.2) { this.parkingLot(cx + sx * 14, cz + sz * 14); continue; }
          const bx0 = cx + sx * 14, bz0 = cz + sz * 14;
          this.building(bx0, bz0, rand(20, 25), rand(20, 25), rand(10, 28), pal(randi(0, 5)));
        }
        break;
      }
      case 'residential': {
        this.lotBase(cx, cz, 'grass');
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          const hx = cx + sx * 14, hz = cz + sz * 13;
          const id = this.houses.length;
          const price = 25000 + randi(0, 10) * 2500 + (bx >= 7 ? 20000 : 0);
          const w = 13, dd = 11, h = randi(0, 2) ? 7 : 3.5;
          this.building(hx, hz, w, dd, h, 'h' + randi(0, 3));
          this.prop(pick(['tree1', 'tree2', 'tree3']), hx + sx * 9, SIDEWALK_H, hz - sz * 2, rand(0, 6), rand(0.8, 1.1), 0.4);
          if (Math.random() < 0.5) this.prop('planter', hx - 4, SIDEWALK_H, hz + sz * (dd / 2 + 1.2), 0, 1);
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
        for (const px of [-14, -7, 7, 14]) this.prop('planter', cx + px, SIDEWALK_H, cz + 18, 0, 1, 0.7);
        for (const px of [-20, 20]) this.prop('palm', cx + px, SIDEWALK_H, cz + 22, rand(0, 6), 1, 0.4);
        this.poi('cityhall', 'Мэрия', cx, cz + 10, '#ffd24d', 'М');
        this.atm(cx + 24, front - 1, 0);
        break;
      }
      case 'bank': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 6, 38, 28, 22, 'f2');
        this.sign('БАНК', cx, SIDEWALK_H + 18, cz + 8.1, 0, 12, 3, '#1a7a3a');
        this.poi('bank', 'Банк', cx, cz + 11, '#3ddc84', '$');
        this.atm(cx + 22, front - 1, 0); this.atm(cx - 22, front - 1, 0);
        this.atm(cx + 22, front - 1, Math.PI / 2);
        for (const px of [-12, 12]) this.prop('planter', cx + px, SIDEWALK_H, cz + 14, 0, 1, 0.7);
        break;
      }
      case 'shop': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx, cz - 8, 30, 20, 6, 'f1');
        this.building(cx + 22, cz - 20, 12, 14, 20, 'f3');
        this.sign('24/7 МАГАЗИН', cx, SIDEWALK_H + 4.6, cz + 2.1, 0, 14, 2.5, '#c0392b');
        this.poi('shop', 'Магазин 24/7', cx, cz + 6, '#ff6b6b', '🛒');
        this.atm(cx - 9, front - 1, 0);
        this.atm(cx + 12, front - 1, 0);
        break;
      }
      case 'gas': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx - 14, cz - 16, 22, 14, 5, 'f1');
        this.sign('АЗС', cx - 14, SIDEWALK_H + 4, cz - 8.9, 0, 6, 2, '#e67e22');
        const canopy = new THREE.Mesh(new THREE.BoxGeometry(26, 0.8, 16), new THREE.MeshStandardMaterial({ color: '#e8e8e8', emissive: '#fff8e0', emissiveIntensity: 0 }));
        canopy.position.set(cx + 6, SIDEWALK_H + 6, cz + 10);
        this.props.add(canopy);
        this.nightMats.push(canopy.material);
        const stripe = new THREE.Mesh(new THREE.BoxGeometry(26.2, 0.4, 16.2), mat('#e67e22'));
        stripe.position.set(cx + 6, SIDEWALK_H + 6.4, cz + 10); this.props.add(stripe);
        for (const px of [-1, 1]) for (const pz of [-1, 1]) this.column(cx + 6 + px * 11, cz + 10 + pz * 6, 6, 0.6, '#ddd');
        for (const px of [-5, 5]) {
          this.prop('fuelpump', cx + 6 + px, SIDEWALK_H, cz + 10, 0, 1);
          this.addCollider(cx + 6 + px - 0.6, cz + 9.6, cx + 6 + px + 0.6, cz + 10.4, 'prop');
        }
        for (let i = 0; i < 3; i++) this.prop('barrier', cx - 2 + i * 8, SIDEWALK_H, cz + 22, 0, 1);
        this.poi('gas', 'Заправка', cx + 6, cz + 14, '#ffa94d', '⛽');
        this.atm(cx + 20, front - 1, 0);
        break;
      }
      case 'dealer': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 18, 44, 18, 9, 'f5');
        this.sign('АВТОСАЛОН', cx, SIDEWALK_H + 7.5, cz - 8.9, 0, 18, 2.6, '#222');
        const models = ['hatch', 'sedan', 'suv', 'muscle'];
        models.forEach((m, i) => {
          const car = makeCar(m, CAR_COLORS[i * 2 % CAR_COLORS.length]);
          car.group.position.set(cx - 22 + i * 11, SIDEWALK_H, cz + 4);
          car.group.rotation.y = 0.5;
          this.props.add(car.group);
          this.addCollider(cx - 24 + i * 11, cz + 1.5, cx - 20 + i * 11, cz + 6.5, 'prop');
        });
        const showcase = makeCar('sport', '#20252c');
        showcase.group.position.set(cx + 22, SIDEWALK_H, cz + 4);
        showcase.group.rotation.y = 0.5;
        this.props.add(showcase.group);
        this.addCollider(cx + 20, cz + 1.5, cx + 24, cz + 6.5, 'prop');
        this.poi('dealer', 'Автосалон', cx, cz + 16, '#4dabf7', '🚗');
        break;
      }
      case 'school': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx - 8, cz - 10, 34, 22, 10, 'f4');
        this.sign('АВТОШКОЛА', cx - 8, SIDEWALK_H + 8, cz + 1.1, 0, 14, 2.4, '#2c7be5');
        // площадка с конусами
        for (let i = 0; i < 8; i++) this.prop('cone', cx + 18 + (i % 2) * 3, SIDEWALK_H, cz - 22 + i * 5, rand(0, 6));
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
        const w = new THREE.Mesh(new THREE.CylinderGeometry(4.5, 4.5, 0.1, 20), new THREE.MeshStandardMaterial({ color: '#3a8fd0', emissive: '#103050' }));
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
        this.atm(cx + 26, front - 1, 0);
        // КПЗ во дворе: камера с решёткой
        this.jailCell(cx + 25, cz - 15);
        for (const k of [0, 1]) {
          const pc2 = makeCar('police', '#1b1b1b');
          pc2.group.position.set(cx + 4 + k * 5, SIDEWALK_H, cz + 14); pc2.group.rotation.y = Math.PI;
          this.props.add(pc2.group);
          this.addCollider(cx + 3 + k * 5, cz + 11.6, cx + 5 + k * 5, cz + 16.4, 'prop');
        }
        for (let i = 0; i < 4; i++) this.prop('barrier', cx - 6 + i * 3.2, SIDEWALK_H, cz + 22, 0);
        break;
      }
      case 'station': {
        this.stationBlock(cx, cz);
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
        const rockMat = new THREE.MeshStandardMaterial({ color: '#5a544e', roughness: 0.95 });
        const oreMat = new THREE.MeshStandardMaterial({ color: '#a8853a', roughness: 0.45, metalness: 0.6, emissive: '#1a1000' });
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 2;
          const x = cx + 6 + Math.cos(a) * 16, z = cz + Math.sin(a) * 16;
          const r = new THREE.Mesh(rockGeo(rand(1.8, 2.6)), i % 2 ? oreMat : rockMat);
          r.castShadow = r.receiveShadow = true;
          r.position.set(x, SIDEWALK_H + 0.6, z); r.rotation.set(0, rand(0, 6), 0);
          this.props.add(r);
          this.addCollider(x - 1.5, z - 1.5, x + 1.5, z + 1.5, 'prop');
          this.minerRocks.push({ x: x + Math.cos(a) * -3.2, z: z + Math.sin(a) * -3.2, mesh: r });
        }
        const cart = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.4, 3.6), mat('#5a4a3a'));
        cart.position.set(cx - 18, SIDEWALK_H + 0.9, cz + 16); this.props.add(cart);
        this.addCollider(cx - 19.3, cz + 14.2, cx - 16.7, cz + 17.8, 'prop');
        this.mineDrop = { x: cx - 18, z: cz + 20 };
        for (let i = 0; i < 4; i++) this.prop('barrier', cx + 10 + i * 4, SIDEWALK_H, cz - 26, 0, 1);
        for (let i = 0; i < 5; i++) this.prop('cone', cx - 4 + i * 2.5, SIDEWALK_H, cz + 24, rand(0, 6));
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
        this.atm(cx + 26, front - 1, 0);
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
      case 'gang_north':
      case 'gang_south':
      case 'gang_east': {
        const north = d !== 'gang_south', east = d === 'gang_east';
        this.lotBase(cx, cz, 'dirt');
        this.building(cx - 12, cz - 12, 26, 20, 10, 'brick', SIDEWALK_H, true, { store: false });
        this.building(cx + 18, cz - 18, 16, 16, 7, 'f5', SIDEWALK_H, true, { store: false });
        this.graffiti(cx - 12, cz - 1.9, 0, north ? 0 : 2);
        this.graffiti(cx + 18, cz - 9.9, 0, north ? 1 : 3);
        this.graffiti(cx - 25.1, cz - 12, -Math.PI / 2, north ? 2 : 0);
        for (const [x, z] of [[cx + 4, cz + 10], [cx - 10, cz + 14]]) {
          this.prop('burn_barrel', x, SIDEWALK_H, z, 0, 1, 0.4);
          this.burnSpots.push([x, z]);
        }
        this.prop('dumpster', cx + 8, SIDEWALK_H, cz - 4, 0, 1, 1.2);
        this.prop('mattress', cx - 2, SIDEWALK_H, cz + 18, 0.4);
        for (let i = 0; i < 4; i++) this.prop('fence', cx - 24 + i * 4, SIDEWALK_H, cz + 26, 0, 1);
        this.crates(cx + 20, cz + 6, 5);
        this.poi(d, east ? 'Штаб «Восточных»' : north ? 'Штаб «Северных»' : 'Штаб «Южных»', cx, cz + 6, east ? '#339af0' : north ? '#40c057' : '#be4bdb', '☠');
        break;
      }
      case 'camp': {
        // лагерь бездомных под эстакадой/на пустыре
        this.lotBase(cx, cz, 'dirt');
        this.building(cx, cz - 22, 50, 12, 8, 'brick', SIDEWALK_H, true, { store: false });
        this.graffiti(cx - 10, cz - 15.9, 0, 1);
        this.graffiti(cx + 12, cz - 15.9, 0, 3);
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          this.prop(i % 2 ? 'tent' : 'mattress', cx + Math.cos(a) * 10, SIDEWALK_H, cz + Math.sin(a) * 10, a + Math.PI / 2, 1, i % 2 ? 1 : 0);
        }
        this.prop('burn_barrel', cx, SIDEWALK_H, cz, 0, 1, 0.4);
        this.burnSpots.push([cx, cz]);
        this.prop('cardboard_box', cx + 16, SIDEWALK_H, cz + 4, 0.3);
        this.prop('cardboard_box', cx - 15, SIDEWALK_H, cz - 6, 1.2);
        this.prop('dumpster', cx + 20, SIDEWALK_H, cz - 12, 0, 1, 1.2);
        this.prop('dumpster', cx - 20, SIDEWALK_H, cz - 12, 0, 1, 1.2);
        this.prop('shopping_cart', cx + 6, SIDEWALK_H, cz + 14, 0.8);
        this.poi('camp', 'Лагерь бездомных', cx, cz + 4, '#c0a070', '⛺');
        break;
      }
      case 'villa': {
        // богатый район: виллы с бассейнами
        this.lotBase(cx, cz, 'grass');
        for (const sx of [-1, 1]) {
          const hx = cx + sx * 14, hz = cz - 6;
          const id = this.houses.length;
          this.building(hx, hz, 18, 14, 7, 'h' + randi(0, 3));
          this.building(hx + sx * 3, hz - 2, 10, 9, 4, 'f4', SIDEWALK_H + 7.46, false, { store: false });
          const pool = new THREE.Mesh(new THREE.BoxGeometry(8, 0.1, 4.5), new THREE.MeshStandardMaterial({ color: '#3fb6e0', roughness: 0.08, metalness: 0.1, emissive: '#06303d' }));
          pool.position.set(hx, SIDEWALK_H + 0.06, hz + 13); this.props.add(pool);
          for (const k of [-1, 1]) this.prop('palm', hx + k * 7, SIDEWALK_H, hz + 13, rand(0, 6), 1, 0.3);
          const door = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.6), mat('#3a2614'));
          door.position.set(hx, SIDEWALK_H + 1.3, hz + 7.02); this.props.add(door);
          this.houses.push({ id, x: hx + 4, z: hz + 9, price: 120000 + randi(0, 12) * 10000, cls: 'Элитный · Вексор-Хиллз' });
        }
        for (let i = 0; i < 6; i++) this.prop('fence', cx - 26 + i * 10.4, SIDEWALK_H, cz + 28, 0, 1);
        break;
      }
      case 'park2': {
        this.lotBase(cx, cz, 'grass');
        this.buildCourt(cx, cz);
        break;
      }
      case 'fbi': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 4, 36, 30, 62, 'f0');
        this.building(cx, cz - 4, 22, 18, 14, 'f0', SIDEWALK_H + 62.46, false, { store: false });
        this.antenna(cx + 4, SIDEWALK_H + 76.9, cz - 6, 16);
        this.sign('ФБР', cx, SIDEWALK_H + 9, cz + 11.1, 0, 10, 2.8, '#0b1b3a');
        for (let i = 0; i < 4; i++) this.prop('bollard', cx - 9 + i * 6, SIDEWALK_H, cz + 20, 0, 1, 0.2);
        for (const k of [0, 1]) {
          const c = makeCar('suv', '#111111');
          c.group.position.set(cx + 16 + k * 0, SIDEWALK_H, cz + 16 + k * 6); c.group.rotation.y = Math.PI / 2;
          this.props.add(c.group);
          this.addCollider(cx + 13, cz + 14.8 + k * 6, cx + 19, cz + 17.2 + k * 6, 'prop');
        }
        this.flag(cx - 16, cz + 20);
        this.poi('fbi', 'ФБР', cx, cz + 15, '#1c7ed6', 'F');
        break;
      }
      case 'gov': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 10, 40, 24, 26, 'f4');
        for (let i = -2; i <= 2; i++) this.column(cx + i * 7, cz + 4, 18, 0.8);
        this.bucket('roof', roofGeo(cx, cz + 3.5, 40, 6, SIDEWALK_H + 18));
        this.addCollider(cx - 20, cz - 22, cx + 20, cz + 6.5, 'bld');
        this.sign('ПРАВИТЕЛЬСТВО', cx, SIDEWALK_H + 20, cz + 2.1, 0, 20, 2.6, '#5a4510');
        this.flag(cx - 10, cz + 22); this.flag(cx + 10, cz + 22);
        this.poi('gov', 'Правительство', cx, cz + 12, '#fab005', 'П');
        break;
      }
      case 'news': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx - 6, cz - 8, 34, 24, 30, 'f3');
        this.antenna(cx - 6, SIDEWALK_H + 30.9, cz - 8, 26);
        this.sign('СМИ · РАДИО «ГОРОД FM»', cx - 6, SIDEWALK_H + 6, cz + 4.1, 0, 20, 2.4, '#862e9c');
        this.prop('billboard', cx + 22, SIDEWALK_H, cz + 10, -0.4, 1, 0.5);
        const van = makeCar('van', '#e8e8e8');
        van.group.position.set(cx + 14, SIDEWALK_H, cz + 18); van.group.rotation.y = Math.PI / 2;
        this.props.add(van.group);
        this.addCollider(cx + 11, cz + 16.8, cx + 17, cz + 19.2, 'prop');
        this.poi('news', 'СМИ', cx - 6, cz + 10, '#cc5de8', '📰');
        break;
      }
      case 'arena': {
        // Арена для дуэлей 1 на 1: бетонная площадка, забор, укрытия из блоков и ящиков
        this.lotBase(cx, cz, 'concrete');
        const minX = cx - 26, maxX = cx + 26, minZ = cz - 27, maxZ = cz + 19;
        const wallM = mat('#5d6168', { roughness: 0.9 });
        const wall = (x1, z1, x2, z2) => {
          const w = Math.max(0.5, x2 - x1), d = Math.max(0.5, z2 - z1);
          const m = new THREE.Mesh(new THREE.BoxGeometry(w, 3.2, d), wallM);
          m.position.set((x1 + x2) / 2, SIDEWALK_H + 1.6, (z1 + z2) / 2);
          m.castShadow = m.receiveShadow = true;
          this.props.add(m);
          this.addCollider(x1, z1, x2, z2);
        };
        wall(minX, minZ, maxX, minZ + 0.5); wall(minX, maxZ - 0.5, maxX, maxZ);
        wall(minX, minZ, minX + 0.5, maxZ); wall(maxX - 0.5, minZ, maxX, maxZ);
        // разметка пола
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX - 1, maxZ - minZ - 1), new THREE.MeshStandardMaterial({ color: '#3a3d44', roughness: 0.95 }));
        floor.rotation.x = -Math.PI / 2; floor.position.set(cx, SIDEWALK_H + 0.02, (minZ + maxZ) / 2); floor.receiveShadow = true; this.props.add(floor);
        const lineM = new THREE.MeshBasicMaterial({ color: '#ff3045' });
        const ln = new THREE.Mesh(new THREE.PlaneGeometry(maxX - minX - 2, 0.25), lineM);
        ln.rotation.x = -Math.PI / 2; ln.position.set(cx, SIDEWALK_H + 0.04, (minZ + maxZ) / 2); this.props.add(ln);
        // укрытия (симметрично для обеих сторон)
        const covers = [];
        const coverM = mat('#8a6a3a', { roughness: 0.85 }), blockM = mat('#9a9ea6', { roughness: 0.9 });
        const cover = (x, z, w, d, h, m) => {
          const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
          b.position.set(x, SIDEWALK_H + h / 2, z); b.castShadow = b.receiveShadow = true; this.props.add(b);
          const c = { minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h };
          this.addCollider(c.minX, c.minZ, c.maxX, c.maxZ, 'prop');
          covers.push(c);
        };
        const mz = (minZ + maxZ) / 2;
        for (const sd of [-1, 1]) {
          cover(cx - 12, mz + sd * 9, 4, 1, 1.3, blockM);
          cover(cx + 12, mz + sd * 9, 4, 1, 1.3, blockM);
          cover(cx, mz + sd * 6, 1.4, 1.4, 1.4, coverM);
          cover(cx - 20, mz + sd * 3, 1.3, 1.3, 1.3, coverM);
          cover(cx + 20, mz + sd * 3, 1.3, 1.3, 1.3, coverM);
        }
        cover(cx - 6, mz, 1.2, 3, 1.9, blockM);
        cover(cx + 6, mz, 1.2, 3, 1.9, blockM);
        this.sign('АРЕНА · ДУЭЛИ 1 НА 1', cx, SIDEWALK_H + 4.6, maxZ + 0.3, 0, 16, 2.4, '#8a0f1c');
        this.arena = { cx, cz: mz, minX: minX + 1, maxX: maxX - 1, minZ: minZ + 1, maxZ: maxZ - 1, covers,
          spawns: [{ x: cx, z: minZ + 4, ry: 0 }, { x: cx, z: maxZ - 4, ry: Math.PI }] };
        this.poi('arena', 'Арена', cx, maxZ + 4, '#ff3045', '⚔');
        break;
      }
      case 'garbage': {
        this.lotBase(cx, cz, 'concrete');
        this.hangar(cx - 8, cz - 12, 34, 24, 10);
        this.sign('МУСОРОПЕРЕРАБОТКА · МУСОРЩИК', cx - 8, SIDEWALK_H + 6.5, cz + 0.1, 0, 20, 2.4, '#2b8a3e');
        const cm = mat('#2f6b3a', { roughness: 0.7 });
        for (let i = 0; i < 4; i++) {
          const c = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.8, 2), cm);
          c.position.set(cx + 6 + i * 4.2, SIDEWALK_H + 0.9, cz + 16); c.castShadow = true; this.props.add(c);
        }
        this.addCollider(cx + 4.4, cz + 15, cx + 20.4, cz + 17, 'prop');
        this.poi('garbage', 'Работа: Мусорщик', cx - 8, cz + 8, '#69db7c', '🗑');
        this.garbageDrop = { x: cx + 12, z: cz + 13.5 };
        this.garbageBase = { x: cx, z: cz };
        break;
      }
      case 'busdepot': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx - 12, cz - 16, 30, 18, 8, 'f3');
        this.sign('АВТОПАРК · МАРШРУТКИ', cx - 12, SIDEWALK_H + 6.2, cz - 6.9, 0, 16, 2.4, '#e67700');
        for (let i = 0; i < 3; i++) {
          const v = makeCar('van', '#f2c230');
          v.group.position.set(cx + 4 + i * 7, SIDEWALK_H, cz + 4); this.props.add(v.group);
        }
        this.addCollider(cx + 2.9, cz + 1.3, cx + 19.1, cz + 6.7, 'prop');
        this.poi('bus', 'Работа: Водитель маршрутки', cx - 12, cz - 2, '#ffd43b', '🚌');
        this.busSpawn = { x: cx + 14, z: cz + 20, ry: Math.PI / 2 };
        break;
      }
      case 'garden': {
        this.lotBase(cx, cz, 'grass');
        const gh = new THREE.Mesh(new THREE.BoxGeometry(16, 5, 10), new THREE.MeshStandardMaterial({ color: '#cfe8d8', roughness: 0.1, transparent: true, opacity: 0.45 }));
        gh.position.set(cx - 10, SIDEWALK_H + 2.5, cz - 12); this.props.add(gh);
        this.addCollider(cx - 18, cz - 17, cx - 2, cz - 7);
        this.building(cx + 14, cz - 12, 12, 10, 4.5, 'h1');
        this.sign('САДОВАЯ СЛУЖБА «ВЕКСОР-ХИЛЛЗ»', cx + 14, SIDEWALK_H + 3.6, cz - 6.9, 0, 14, 2, '#2b8a3e');
        for (let i = 0; i < 8; i++) this.trees.push([cx - 24 + i * 7, cz + 18]);
        this.poi('gardener', 'Работа: Садовник', cx + 14, cz - 2, '#8ce99a', '🌿');
        break;
      }
      case 'casino': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 8, 46, 28, 20, 'f0');
        const neon = new THREE.Mesh(new THREE.BoxGeometry(30, 3.2, 0.4), new THREE.MeshStandardMaterial({ color: '#ffd43b', emissive: '#ff9f1c', emissiveIntensity: 0.6 }));
        neon.position.set(cx, SIDEWALK_H + 16, cz + 6.3); this.props.add(neon); this.nightMats.push(neon.material);
        this.sign('КАЗИНО «ЗОЛОТАЯ ФИШКА»', cx, SIDEWALK_H + 16, cz + 6.6, 0, 28, 2.8, '#7a0b0b');
        for (let i = -2; i <= 2; i++) this.column(cx + i * 9, cz + 9, 7, 0.5, '#d4b05a');
        this.bucket('roof', roofGeo(cx, cz + 8, 46, 6, SIDEWALK_H + 7));
        for (const k of [-1, 1]) this.prop('palm', cx + k * 20, SIDEWALK_H, cz + 22, rand(0, 6), 1.1, 0.3);
        this.poi('casino', 'Казино', cx, cz + 14, '#ffd43b', '🎰');
        break;
      }
      case 'fire': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx, cz - 12, 42, 22, 11, 'brick');
        for (let i = -1; i <= 1; i++) {
          const gate = new THREE.Mesh(new THREE.PlaneGeometry(9, 7), mat('#b02020'));
          gate.position.set(cx + i * 12, SIDEWALK_H + 3.5, cz - 0.95); this.props.add(gate);
        }
        this.sign('ПОЖАРНАЯ ЧАСТЬ №1', cx, SIDEWALK_H + 9, cz - 0.9, 0, 18, 2.4, '#a61e1e');
        const tower = this.building(cx + 26, cz - 18, 6, 6, 22, 'brick', SIDEWALK_H, true, { store: false });
        this.prop('hydrant', cx - 18, SIDEWALK_H, cz + 8, 0, 1, 0.2);
        this.poi('fire', 'Пожарная часть', cx, cz + 6, '#fa5252', '🔥');
        break;
      }
      case 'army': {
        this.lotBase(cx, cz, 'dirt');
        this.hangar(cx - 10, cz - 12, 34, 24, 11);
        this.building(cx + 20, cz - 18, 14, 18, 8, 'f5', SIDEWALK_H, true, { store: false });
        this.sign('ВОИНСКАЯ ЧАСТЬ', cx - 10, SIDEWALK_H + 7, cz + 0.1, 0, 16, 2.4, '#2b4a1f');
        for (let i = 0; i < 12; i++) this.prop('fence', cx - 30 + i * 5.2, SIDEWALK_H, cz + 28, 0, 1, 0.3);
        for (let i = 0; i < 3; i++) this.prop('police_barrier', cx + 6 + i * 3, SIDEWALK_H, cz + 24, 0, 1);
        const tw = new THREE.Mesh(new THREE.BoxGeometry(3.5, 9, 3.5), mat('#4d5a3a'));
        tw.position.set(cx + 26, SIDEWALK_H + 4.5, cz + 22); this.props.add(tw);
        this.addCollider(cx + 24.2, cz + 20.2, cx + 27.8, cz + 23.8, 'prop');
        for (let k = 0; k < 2; k++) {
          const t = makeCar('van', '#4b5a32');
          t.group.position.set(cx - 18 + k * 10, SIDEWALK_H, cz + 12); this.props.add(t.group);
          this.addCollider(cx - 19.3 + k * 10, cz + 9, cx - 16.7 + k * 10, cz + 15, 'prop');
        }
        this.crates(cx + 16, cz + 4, 8);
        this.flag(cx - 26, cz + 20);
        this.poi('army', 'Армия', cx, cz + 18, '#82c91e', '🎖');
        break;
      }
      case 'mafia': {
        this.lotBase(cx, cz, 'grass');
        this.building(cx, cz - 8, 34, 22, 12, 'h1');
        this.building(cx, cz - 8, 20, 14, 5, 'h1', SIDEWALK_H + 12.46, false, { store: false });
        for (let i = -2; i <= 2; i++) this.column(cx + i * 6, cz + 4.5, 8, 0.5);
        this.bucket('roof', roofGeo(cx, cz + 4, 34, 5, SIDEWALK_H + 8));
        const pool = new THREE.Mesh(new THREE.BoxGeometry(12, 0.1, 5), new THREE.MeshStandardMaterial({ color: '#3fb6e0', roughness: 0.08, emissive: '#06303d' }));
        pool.position.set(cx + 16, SIDEWALK_H + 0.06, cz + 16); this.props.add(pool);
        for (let i = 0; i < 6; i++) this.prop('fence', cx - 26 + i * 10.4, SIDEWALK_H, cz + 28, 0, 1, 0.3);
        for (const k of [-1, 1]) this.prop('palm', cx + k * 22, SIDEWALK_H, cz + 22, rand(0, 6), 1.1, 0.3);
        const c = makeCar('sedan', '#0d0d0d');
        c.group.position.set(cx - 12, SIDEWALK_H, cz + 16); c.group.rotation.y = 0.3; this.props.add(c.group);
        this.addCollider(cx - 13.5, cz + 13.5, cx - 10.5, cz + 18.5, 'prop');
        this.poi('mafia', 'Особняк семьи', cx, cz + 10, '#868e96', '♠');
        break;
      }
      default:
        this.lotBase(cx, cz, 'grass');
    }
  }

  // Центральный вокзал: здание с часовой башней, колоннада, пути с поездом, площадь с фонтаном
  stationBlock(cx, cz) {
    const Y = SIDEWALK_H, B = (n, g) => this.bucket(n, g);
    this.lotBase(cx, cz, 'plaza');
    // --- пути и платформа (за зданием) ---
    B('ballast', groundPlane(cx, cz - 24, LOT - 2, 12, Y + 0.02, 10, 2));
    for (const tz of [cz - 27.3, cz - 20.7]) {
      for (const o of [-0.72, 0.72]) B('metal', boxGeo(cx, Y + 0.16, tz + o, LOT - 2, 0.14, 0.12));
      for (let x = cx - LOT / 2 + 2; x <= cx + LOT / 2 - 2; x += 1.3) B('sleeper', boxGeo(x, Y + 0.07, tz, 0.32, 0.1, 2.3));
    }
    B('platform', boxGeo(cx, Y + 0.2, cz - 24, LOT - 8, 0.4, 3.6));
    for (const o of [-1.7, 1.7]) B('yellowLine', boxGeo(cx, Y + 0.41, cz - 24 + o, LOT - 8, 0.02, 0.18));
    for (let x = cx - 24; x <= cx + 24; x += 8) B('metal', boxGeo(x, Y + 2.4, cz - 24, 0.22, 4.4, 0.22));
    B('metal', boxGeo(cx, Y + 4.7, cz - 24, LOT - 6, 0.18, 5.2));
    // поезд на дальнем пути: 3 вагона
    for (let k = 0; k < 3; k++) {
      const x = cx - 20 + k * 19.5;
      const g = new THREE.BoxGeometry(18.6, 3.2, 2.9);
      g.translate(x, Y + 0.45 + 1.6, cz - 27.3);
      B('train', g);
      B('trainRoof', boxGeo(x, Y + 0.45 + 3.35, cz - 27.3, 18.2, 0.35, 2.5));
      B('sleeper', boxGeo(x, Y + 0.4, cz - 27.3, 16, 0.5, 2.2));
    }
    this.addCollider(cx - 30, cz - 29, cx + 30, cz - 25.8, 'prop');
    // --- здание вокзала ---
    this.building(cx - 16, cz - 10, 14, 12, 11, 'stWall', Y, true, { store: false });
    this.building(cx + 16, cz - 10, 14, 12, 11, 'stWall', Y, true, { store: false });
    this.building(cx, cz - 10, 18, 12, 15, 'stWall', Y, true, { store: false, bare: true });
    // большое остеклённое окно-арка центрального зала
    B('stGlass', boxGeo(cx, Y + 5.4, cz - 3.92, 11, 7.8, 0.12));
    for (let x = cx - 5.5; x <= cx + 5.5; x += 2.2) B('stStone', boxGeo(x, Y + 5.4, cz - 3.85, 0.25, 7.8, 0.2));
    for (const y of [Y + 4.2, Y + 9.3]) B('stStone', boxGeo(cx, y, cz - 3.85, 11.4, 0.25, 0.2));
    const arch = new THREE.CylinderGeometry(5.5, 5.5, 0.12, 24, 1, false, -Math.PI / 2, Math.PI);
    arch.rotateX(-Math.PI / 2); arch.translate(cx, Y + 9.3, cz - 3.92);
    B('stGlass', arch);
    // часовая башня
    B('stWall', wallsGeo(cx, cz - 10, 5.4, 5.4, 9, Y + 15));
    B('cornice', boxGeo(cx, Y + 24.2, cz - 10, 6.2, 0.5, 6.2));
    const spire = new THREE.ConeGeometry(4.3, 5, 4);
    spire.rotateY(Math.PI / 4); spire.translate(cx, Y + 26.9, cz - 10);
    B('houseRoof', spire);
    this.clock = clockFace();
    for (const [dx, dz, ry] of [[0, 2.75, 0], [0, -2.75, Math.PI], [2.75, 0, Math.PI / 2], [-2.75, 0, -Math.PI / 2]]) {
      const c = new THREE.Mesh(new THREE.CircleGeometry(1.9, 32), new THREE.MeshBasicMaterial({ map: this.clock.tex }));
      c.position.set(cx + dx, Y + 20.5, cz - 10 + dz); c.rotation.y = ry;
      this.props.add(c);
    }
    // карниз-колоннада у входа
    for (let i = -3; i <= 3; i++) this.column(cx + i * 6.6, cz - 0.6, 7, 0.45, '#f2eadb');
    B('roof', roofGeo(cx, cz - 2, 44, 4.6, Y + 7));
    B('cornice', boxGeo(cx, Y + 7.25, cz + 0.25, 44.4, 0.6, 0.5));
    // вывески и табло
    this.sign('ЦЕНТРАЛЬНЫЙ ВОКЗАЛ', cx, Y + 8.2, cz + 0.55, 0, 16, 1.4, '#7a1a22');
    const board = new THREE.Mesh(new THREE.PlaneGeometry(7, 2.8), new THREE.MeshBasicMaterial({ map: departureBoard() }));
    board.position.set(cx - 16, Y + 4.2, cz - 3.9); this.props.add(board);
    this.sign('КАССЫ', cx + 16, Y + 4.6, cz - 3.9, 0, 5, 1.1, '#1b2233');
    // --- площадь ---
    const fz = cz + 11;
    const basin = new THREE.CylinderGeometry(4.4, 4.6, 0.75, 28); basin.translate(cx, Y + 0.37, fz); B('stStone', basin);
    const water = new THREE.CylinderGeometry(4.0, 4.0, 0.06, 28); water.translate(cx, Y + 0.68, fz); B('water', water);
    const ped = new THREE.CylinderGeometry(0.55, 0.8, 2.4, 12); ped.translate(cx, Y + 1.5, fz); B('stStone', ped);
    const bowl = new THREE.CylinderGeometry(1.7, 0.6, 0.5, 20); bowl.translate(cx, Y + 2.9, fz); B('stStone', bowl);
    const w2 = new THREE.CylinderGeometry(1.5, 1.5, 0.05, 20); w2.translate(cx, Y + 3.12, fz); B('water', w2);
    this.addCollider(cx - 4.4, fz - 4.4, cx + 4.4, fz + 4.4, 'prop');
    // клумбы
    for (const [dx, dz] of [[-12, 4], [12, 4], [-12, 18], [12, 18]]) {
      B('stStone', boxGeo(cx + dx, Y + 0.3, cz + dz, 6, 0.6, 3));
      B('flowers', groundPlane(cx + dx, cz + dz, 5.4, 2.4, Y + 0.62, 2, 1));
      this.addCollider(cx + dx - 3, cz + dz - 1.5, cx + dx + 3, cz + dz + 1.5, 'prop');
    }
    for (const [dx, dz, ry] of [[0, 6, 0], [0, 16, Math.PI], [-7, 11, Math.PI / 2], [7, 11, -Math.PI / 2]]) this.bench(cx + dx, cz + dz, ry);
    for (const k of [-1, 1]) this.prop('palm', cx + k * 21, Y, cz + 3, rand(0, 6), 1, 0.3);
    for (const k of [-1, 1]) this.prop('planter', cx + k * 5.5, Y, cz + 1.5, 0, 1, 0.5);
    for (let i = 0; i < 4; i++) this.trees.push([cx - 25 + i * 16.6, cz + 26]);
    // стоянка такси
    this.sign('ТАКСИ', cx - 24, Y + 3, cz + 9, Math.PI / 2, 3, 0.9, '#d9a400');
    for (let k = 0; k < 2; k++) {
      const t = makeCar('taxi', '#f2c400');
      t.group.position.set(cx - 26, Y, cz + 13 + k * 6); t.group.rotation.y = 0;
      this.props.add(t.group);
      this.addCollider(cx - 27, cz + 10.7 + k * 6, cx - 25, cz + 15.3 + k * 6, 'prop');
    }
    this.prop('busstop', cx - 16, Y, cz + LOT / 2 - 2.2, Math.PI, 1);
    this.addCollider(cx - 18, cz + LOT / 2 - 3, cx - 14, cz + LOT / 2 - 1.4, 'prop');
    this.poi('station', 'Вокзал (спавн)', cx, cz + 3, '#fff', 'S');
    this.spawn = { x: cx, z: cz + 18.5 };
    this.poi('rent', 'Аренда скутеров', cx + 22, cz + 14, '#ffd43b', '🛵');
    this.poi('porter', 'Работа: Носильщик', cx + 14, cz + 14, '#ffd43b', '🧳');
    this.poi('pizza', 'Работа: Развозчик пиццы', cx + 6, cz + 14, '#ff6b3d', '🍕');
    this.porter = { pick: [-20, -12, -6, 6, 12, 20].map((d) => ({ x: cx + d, z: cz + 19 })), drop: { x: cx - 22, z: cz + 17 } };
  }

  parkingLot(x, z) {
    // разметка парковки и места для машин
    const lineMat = 'parkLine';
    for (let i = 0; i < 5; i++) this.bucket(lineMat, groundPlane(x - 10 + i * 5, z, 0.15, 5.5, SIDEWALK_H + 0.02, 1, 1));
    for (let i = 0; i < 4; i++) this.parkSlots.push({ x: x - 7.5 + i * 5, z, ry: Math.random() < 0.5 ? 0 : Math.PI });
    this.prop('parking_meter', x - 11, SIDEWALK_H, z + 4, 0);
  }

  antenna(x, y, z, h) {
    const g = new THREE.CylinderGeometry(0.08, 0.18, h, 6);
    g.translate(x, y + h / 2, z);
    this.bucket('metal', g);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), this.beaconMat || (this.beaconMat = new THREE.MeshStandardMaterial({ color: '#400', emissive: '#ff2010', emissiveIntensity: 2 })));
    lamp.position.set(x, y + h, z);
    this.props.add(lamp);
  }

  jailCell(x, z) {
    const w = 8, d = 6, h = 3.2;
    this.bucket('concrete', groundPlane(x, z, w, d, SIDEWALK_H + 0.03, 2, 2));
    this.bucket('cornice', boxGeo(x, SIDEWALK_H + h, z, w + 0.4, 0.3, d + 0.4));
    // решётка
    for (let i = 0; i <= w / 0.25; i++) {
      for (const sz of [-1, 1]) {
        const g = new THREE.CylinderGeometry(0.03, 0.03, h, 5);
        g.translate(x - w / 2 + i * 0.25, SIDEWALK_H + h / 2, z + sz * d / 2);
        this.bucket('metal', g);
      }
    }
    for (let i = 0; i <= d / 0.25; i++) {
      for (const sx of [-1, 1]) {
        const g = new THREE.CylinderGeometry(0.03, 0.03, h, 5);
        g.translate(x + sx * w / 2, SIDEWALK_H + h / 2, z - d / 2 + i * 0.25);
        this.bucket('metal', g);
      }
    }
    const t = 0.25;
    this.addCollider(x - w / 2 - t, z - d / 2 - t, x + w / 2 + t, z - d / 2 + t, 'bld');
    this.addCollider(x - w / 2 - t, z + d / 2 - t, x + w / 2 + t, z + d / 2 + t, 'bld');
    this.addCollider(x - w / 2 - t, z - d / 2, x - w / 2 + t, z + d / 2, 'bld');
    this.addCollider(x + w / 2 - t, z - d / 2, x + w / 2 + t, z + d / 2, 'bld');
    this.prop('bench', x, SIDEWALK_H, z - d / 2 + 0.8, 0);
    this.jail = { x, z, exit: { x: x - w / 2 - 3, z: z + d / 2 + 3 } };
    this.poi('jail', 'КПЗ', x, z, '#868e96', '⛓');
  }

  graffiti(x, z, ry, k) {
    if (!this.grafTex) this.grafTex = [];
    if (!this.grafTex[k]) this.grafTex[k] = A.tex['graffiti' + k] || TX.graffitiTexture?.(k) || grafCanvas(k);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(6, 3), new THREE.MeshStandardMaterial({ map: this.grafTex[k], transparent: true, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(x + Math.sin(ry) * 0.05, SIDEWALK_H + 2, z + Math.cos(ry) * 0.05);
    m.rotation.y = ry;
    this.props.add(m);
  }

  // Припаркованные машины (вызывается после создания мира)
  spawnParked(Vehicle) {
    const models = ['sedan', 'hatch', 'hatch', 'suv', 'muscle', 'sedan', 'sport'];
    this.parked = [];
    for (const s of this.parkSlots) {
      if (Math.random() < 0.3) continue;
      const v = new Vehicle(pick(models), pick(CAR_COLORS), s.x, s.z, s.ry, { kind: 'parked', locked: true });
      v.y = SIDEWALK_H; v.group.position.y = SIDEWALK_H;
      this.parked.push(v);
    }
  }

  column(x, z, h, r = 0.6, color = '#e9e4d8') {
    const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, 10), mat(color));
    c.position.set(x, SIDEWALK_H + h / 2, z);
    this.props.add(c);
    this.addCollider(x - r, z - r, x + r, z + r, 'prop');
  }

  bench(x, z, ry) {
    // модель скамейки смотрит в -Z (спинка в +Z)
    this.prop('bench', x, SIDEWALK_H, z, ry + Math.PI, 1);
    this.addCollider(x - 0.9, z - 0.9, x + 0.9, z + 0.9, 'prop');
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

  // ry — куда смотрит экран (в город: к дороге). Точка действия — перед аппаратом
  atm(x, z, ry = 0) {
    this.prop('atm', x, SIDEWALK_H, z, ry, 1);
    const wx = Math.abs(Math.cos(ry)) * 0.42 + Math.abs(Math.sin(ry)) * 0.32, wz = Math.abs(Math.sin(ry)) * 0.42 + Math.abs(Math.cos(ry)) * 0.32;
    this.addCollider(x - wx, z - wz, x + wx, z + wz, 'prop');
    this.poi('atm', 'Банкомат', x + Math.sin(ry) * 1.15, z + Math.cos(ry) * 1.15, '#3ddc84', '$');
  }

  // Банкоматы на тротуарах: стоят у бордюра и смотрят на проезжую часть. Не в каждом квартале — по правилу, которое
  // зависит от номера квартала, поэтому после перезахода они там же. Ставятся после застройки, чтобы не попасть внутрь
  // дома и не перегородить вход к метке
  sidewalkAtms() {
    let n = 0;
    for (let bx = 0; bx < N && this.atmAtms < 8; bx++)
      for (let bz = 0; bz < N && this.atmAtms < 8; bz++) {
        const d = this.district(bx, bz);
        if (d !== 'downtown' && d !== 'midrise') continue;
        const cx = blockCenter(bx), cz = blockCenter(bz), o = LOT / 2 - 0.8, side = (bx * 3 + bz) % 4, a = ((bx * 11 + bz * 7) % 25) - 12;
        const [x, z, ry] = [[cx + a, cz + o, Math.PI], [cx + a, cz - o, 0], [cx + o, cz + a, -Math.PI / 2], [cx - o, cz + a, Math.PI / 2]][side];
        if (this.pois.some((q) => Math.hypot(q.x - x, q.z - z) < 9 || Math.hypot(q.x - x - Math.sin(ry) * 1.15, q.z - z - Math.cos(ry) * 1.15) < 3)) continue;
        if (this.inSolid(x, z, 0.7) || this.inSolid(x + Math.sin(ry) * 1.15, z + Math.cos(ry) * 1.15, 0.7)) continue;
        this.atmAtms = (this.atmAtms || 0) + 1; n++;
        this.atm(x, z, ry);
      }
    return n;
  }

  // Точка (с запасом r) внутри дома или уличного объекта
  inSolid(x, z, r = 0.5) {
    const cs = this.grid.get(Math.floor(x / 24) + ',' + Math.floor(z / 24)) || this.colliders;
    return cs.some((c) => x > c.minX - r && x < c.maxX + r && z > c.minZ - r && z < c.maxZ + r);
  }

  crates(x, z, n) {
    for (let i = 0; i < n; i++) {
      this.prop('crate', x + (i % 3) * 1.25 - 1.25, SIDEWALK_H + Math.floor(i / 6) * 1.2, z + (Math.floor(i / 3) % 2) * 1.25, rand(-0.15, 0.15));
    }
    this.addCollider(x - 2.2, z - 0.8, x + 2.2, z + 2.2, 'prop');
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

  // Светофоры на перекрёстках внутри города
  buildLamps() {
    const c = ROAD / 2 + 0.9;
    this.tlights = [[], []];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
      const X = roadLine(i), Z = roadLine(j);
      if (Math.abs(X) > HALF || Math.abs(Z) > HALF) continue;
      // базовая конфигурация: поток +X, столб в углу (-c,+c), консоль в -Z. k — четверть оборота вокруг центра перекрёстка.
      // У каждого столба свои материалы фонарей и свой перекрёсток: сигнал каждой оси считает traffic.js
      for (let k = 0; k < 4; k++) {
        const th = (k * Math.PI) / 2, ox = -c * Math.cos(th) + c * Math.sin(th), oz = c * Math.cos(th) + c * Math.sin(th);
        const x = X + ox, z = Z + oz;
        if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue;
        this.tlights[k % 2].push({ x, y: SIDEWALK_H, z, th, i, j, axis: k % 2, lamp: null, state: '' });
        this.addCollider(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'prop');
      }
    }
  }

  buildOutskirts() {
    const flat = (name, x, z, w, d, y) => this.bucket(name, groundPlane(x, z, w, d, y, w / 8, d / 8));
    const box = (name, ...args) => this.bucket(name, boxGeo(...args));
    // The ocean covers the grass plane. The sand ribbon overlaps its inner edge.
    const sea = new THREE.Mesh(groundPlane(-HALF - 1008, 0, 2000, 4000, -0.085, 1, 1), this.mats.water);
    this.scene.add(sea);
    this.mats.beach = new THREE.MeshStandardMaterial({ map: TX.terrainTexture(false), color: '#ffdc9e', roughness: 1 });
    this.mats.foam = new THREE.MeshStandardMaterial({ color: '#98e2d7', roughness: 0.34 });
    this.mats.mesa = new THREE.MeshStandardMaterial({ map: TX.terrainTexture(true), color: '#c9754e', flatShading: true });
    // Build strips in short sections so city chunk culling still works.
    const strip = (name, start, end, left, right, y, north = false) => {
      for (let a = start; a < end; a += 156) {
        const b = Math.min(end, a + 156);
        const rows = Math.ceil((b - a) / 6);
        const g = new THREE.PlaneGeometry(1, 1, 1, rows);
        g.rotateX(-Math.PI / 2);
        const { position, uv } = g.attributes;
        for (let i = 0; i <= rows; i++) {
          const t = a + (b - a) * i / rows;
          for (let j = 0; j < 2; j++) {
            const u = j ? right(t) : left(t);
            const k = i * 2 + j;
            if (north) position.setXYZ(k, -t, y, u);
            else position.setXYZ(k, u, y, t);
            uv.setXY(k, j, -t / 8);
          }
        }
        this.bucket(name, g);
      }
    };
    strip('beach', -900, 900, shore, () => -HALF - 6.9, -0.028);
    strip('foam', -900, 900, z => shore(z) - 1.8 - Math.sin(z * 0.45), shore, -0.05);
    flat('beach', 0, -HALF - 132, HALF * 2 + 14, 250, -0.04);
    for (const route of routes) {
      const { at, north } = route;
      const lane = (m, offset, width, y) => strip(m, -HALF, HALF,
        t => at(t) + offset - width / 2, t => at(t) + offset + width / 2, y, north);
      lane('inter', 0, 10, 0.008);
      lane('yellowLine', 0, 0.14, 0.028);
      for (const s of [-1, 1]) lane('parkLine', s * 4.6, 0.16, 0.025);
      for (const t of exits) {
        const length = -HALF - at(t);
        const mid = -HALF - length / 2;
        if (north) flat('inter', -t, mid, 10, length, 0.038);
        else flat('inter', mid, t, length, 10, 0.038);
      }
    }
    for (let z = -610; z < 620; z += 19) {
      if (piers.some(p => Math.abs(z - p) < 8)) continue;
      const x = coast(z) - 7;
      this.prop('palm', x, -0.03, z, z, 0.95 + 0.18 * Math.sin(z), 0.32);
      if (Math.abs(z % 95) < 10) this.bench(x - 3, z, Math.PI / 2);
    }
    for (const z of piers) {
      const edge = -HALF - 60;
      box('sleeper', edge + 14, -0.09, z, 28, 0.21, 10);
      for (const s of [-1, 1]) {
        box('metal', edge + 10, 0.86, z + s * 4.8, 20, 0.12, 0.14);
        this.addCollider(edge, z + s * 4.8 - 0.1, edge + 20, z + s * 4.8 + 0.1, 'prop');
        for (let k = 0; k <= 20; k += 4) box('sleeper', edge + k, 0.36, z + s * 4.8, 0.22, 1.2, 0.22);
      }
      box('metal', edge, 0.5, z, 0.16, 1, 10);
      if (z !== 0) continue;
      const x = edge + 5;
      for (let i = 0; i < 5; i++) {
        const r = 2.5 - i * 0.24;
        this.bucket(i % 2 ? 'clay' : 'parkLine', new THREE.CylinderGeometry(r - 0.24, r, 3, 16).translate(x, 1.5 + i * 3, z));
      }
      this.addCollider(x - 2.4, z - 2.4, x + 2.4, z + 2.4, 'prop');
      this.bucket('metal', new THREE.CylinderGeometry(2, 2, 0.35, 16).translate(x, 15, z));
      this.bucket('stGlass', new THREE.CylinderGeometry(1.15, 1.15, 2, 12).translate(x, 16, z));
      this.bucket('clay', new THREE.ConeGeometry(1.8, 1.65, 12).translate(x, 17.8, z));
    }
    // Stacked sandstone outcrops flank the northern highway.
    for (let x = -590; x < 600; x += 29) {
      const z = canyon(-x) - 18;
      const h = 9 + 6 * Math.sin(x * 0.11);
      for (let i = 0; i < 3; i++) {
        const r = 10 - 2 * i;
        this.bucket('mesa', new THREE.CylinderGeometry(r - 1, r, h / 3, 7)
          .rotateY(x).translate(x, (i + 0.5) * h / 3, z));
      }
      this.addCollider(x - 9, z - 9, x + 9, z + 9, 'prop');
    }
  }

  buildCourt(x, z) {
    const y = SIDEWALK_H + 0.03;
    const slab = (m, dx, dz, w, d, dy) =>
      this.bucket(m, groundPlane(x + dx, z + dz, w, d, y + dy, 1, 1));
    slab('court', 0, 0, 18, 32, 0);
    slab('cornice', 0, 0, 15, 0.13, 0.02);
    for (const s of [-1, 1]) {
      slab('clay', 0, s * 11, 5, 6, 0.01);
      slab('cornice', 0, s * 14, 15, 0.13, 0.02);
      slab('cornice', s * 7.5, 0, 0.13, 28, 0.02);
      this.bucket('metal', boxGeo(x, y + 1.9, z + s * 14, 0.18, 3.8, 0.18));
      this.bucket('cornice', boxGeo(x, y + 3.5, z + s * 13.8, 1.8, 1.1, 0.15));
      const rim = new THREE.TorusGeometry(0.24, 0.035, 5, 16);
      rim.rotateX(Math.PI / 2).translate(x, y + 3.05, z + s * 13.5);
      this.bucket('clay', rim);
      this.addCollider(x - 0.2, z + s * 14 - 0.2, x + 0.2, z + s * 14 + 0.2, 'prop');
      this.bench(x + s * 11, z, s * Math.PI / 2);
      for (let i = -2; i <= 2; i++) this.prop('palm', x + s * 16, y, z + i * 11, i, 1.12, 0.32);
    }
    // Keep the original random sequence for the following city blocks.
    for (let i = 0; i < 12; i++) this.trees.push([x + (i % 2 ? 1 : -1) * rand(20, 26), z + rand(-26, 26)]);
  }

  buildTrees() {
    // деревья по краям тротуаров в жилых/средних районах
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const d = this.district(i, j);
      const cx = blockCenter(i), cz = blockCenter(j);
      if (i < 4 && d === 'residential') {
        for (const k of [-1, 0, 1]) this.prop('palm', cx + k * 16, SIDEWALK_H, cz + LOT / 2 - 1.5, j + k, 1.15, 0.3);
      } else if (d === 'residential' || d === 'midrise') {
        for (let k = -1; k <= 1; k++) this.trees.push([cx + k * 12 - 4, cz + LOT / 2 - 1.5]);
      } else if (d === 'downtown') {
        for (const k of [-1, 1]) this.prop('palm', cx + k * 10, SIDEWALK_H, cz + LOT / 2 - 1.5, rand(0, 6), rand(0.9, 1.1), 0.3);
      }
    }
    for (const [x, z] of this.trees) this.prop(pick(['tree1', 'tree2', 'tree3']), x, this.groundY(x, z), z, rand(0, 6), rand(0.8, 1.25), 0.35);
    // лес за городом (без коллизий)
    const forest = this.trees.length;
    for (let i = 0; i < 420; i++) {
      const a = Math.random() * Math.PI * 2, r = HALF + rand(25, 260);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const tree = pick(['tree1', 'tree2', 'tree3', 'tree1']), angle = rand(0, 6), size = rand(0.9, 1.6);
      if (x > -HALF && z > -HALF && (x > HALF + 8 || z > HALF + 8)) this.prop(tree, x, 0, z, angle, size);
    }
    this.forestCount = forest;
  }

  // Создание InstancedMesh для всех пропов
  buildProps() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    const shadowProps = /tree|palm|streetlight|trafficlight|busstop|fuelpump|watertank/;
    const make = (name, list, matOverride) => {
      const parts = propParts(name);
      // разбивка по чанкам 6x6: работает отсечение по камере и по дальности
      const CN = 6, CH = (2 * HALF + 520) / CN, groups = new Map();
      for (const it of list) {
        const ci = Math.max(0, Math.min(CN - 1, Math.floor((it[0] + HALF + 260) / CH)));
        const cj = Math.max(0, Math.min(CN - 1, Math.floor((it[2] + HALF + 260) / CH)));
        const k = ci * CN + cj;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(it);
      }
      for (const part of parts) {
        const material = matOverride?.(part.material) || part.material;
        for (const sub of groups.values()) {
          const im = new THREE.InstancedMesh(part.geometry, material, sub.length);
          sub.forEach(([x, y, z, ry, s], i) => {
            m.compose(p.set(x, y, z), q.setFromAxisAngle(Y, ry), sv.set(s, s, s)).multiply(part.matrix);
            im.setMatrixAt(i, m);
          });
          im.computeBoundingSphere();
          im.castShadow = shadowProps.test(name) && this.quality !== 'low';
          im.receiveShadow = true;
          this.scene.add(im);
          this.chunks.push(im);
        }
        if (/LampGlow|Fire/.test(material.name)) this.lampMats.add(material);
      }
    };
    this.lampMats = new Set();
    for (const [name, list] of Object.entries(this.propInst)) make(name, list);
    // светофоры: столбы из props.glb у каждого перекрёстка, но фонари у каждого свои — оси и перекрёстки не зависят друг от друга.
    // Если модели нет (не загрузилась), столб собирается из коробок (props.js), как на карте GTA SA
    this.tlPoles = [];
    const src = propParts('trafficlight');
    for (const list of this.tlights) for (const t of list) {
      const g = new THREE.Group();
      t.lamp = lampMaterials();
      if (src.length) {
        for (const part of src) {
          let mt = part.material;
          if (/^TL_/.test(mt.name)) {
            const key = mt.name.slice(3).toLowerCase();
            mt = t.lamp[key] ? t.lamp[key] : mt;
          }
          const me = new THREE.Mesh(part.geometry, mt); me.matrixAutoUpdate = false; me.matrix.copy(part.matrix);
          g.add(me);
        }
      } else g.add(lightModel([t.lamp.red, t.lamp.yellow, t.lamp.green], { arm: 2.2 }));
      g.position.set(t.x, t.y, t.z); g.rotation.y = t.th;
      g.traverse((o) => { if (o.isMesh) { o.castShadow = this.quality !== 'low'; o.receiveShadow = true; } return false; });
      this.props.add(g); t.group = g; this.tlPoles.push(t);
    }
    this.trashBins = (this.propInst.trashbin || []).concat(this.propInst.dumpster || []).map(([x, , z]) => ({ x, z }));
    this.propInst = {};
    // огонь в бочках
    this.fires = this.burnSpots.map(([x, z]) => {
      const l = new THREE.PointLight('#ff8a3a', 8, 14, 1.8);
      l.position.set(x, SIDEWALK_H + 1.4, z);
      this.scene.add(l);
      return l;
    });
    // точечные источники света от ближайших фонарей (ночью)
    const nl = this.quality === 'high' ? 6 : this.quality === 'medium' ? 3 : 0;
    for (let i = 0; i < nl; i++) {
      const l = new THREE.PointLight('#ffcf8a', 0, 22, 1.6);
      this.scene.add(l);
      this.pointLights.push(l);
    }
  }

  // Вызывается каждый кадр: фазы светофоров и свет фонарей рядом с игроком
  update(dt, px, pz) {
    if (this.clock && G.time != null) this.clock.draw(G.time);
    // Сигнал каждого столба даёт traffic.js (по перекрёстку и оси; без него — простой общий цикл).
    // Материалы меняются только при смене сигнала. Дальние столбы не рисуются.
    this.tlT = G.traffic?.t ?? (this.tlT || 0) + dt;
    // без traffic.js столбы светят по тому же циклу (phaseOf), только по одному на весь город: ось X начинает первой
    const plain = (axis) => phaseOf({ o: 0 }, axis, this.tlT);
    const far = (this.drawDistance || 200) + 30, sig = this.tlSignal;
    for (const t of this.tlPoles || []) {
      const d2 = (t.x - px) ** 2 + (t.z - pz) ** 2;
      if (t.group) t.group.visible = d2 < far * far;
      if (d2 > (far + 20) ** 2) continue;
      const s = (sig ? sig(t.axis, t.i, t.j) : plain(t.axis)) || 'red';
      if (t.state !== s) { t.state = s; t.lamp.set(s); }
    }
    this.fireFxT = (this.fireFxT || 0) - dt;
    if (this.fireFxT <= 0) {
      this.fireFxT = 0.1;
      for (const f of this.fires || []) f.intensity = (3 + this.night * 14) * (0.8 + Math.random() * 0.35);
      for (const m of this.lampMats || []) if (/Fire/.test(m.name)) m.emissiveIntensity = 2.5 + Math.random();
    }
    // дальние чанки города не рисуем (за туманом)
    this.chT = (this.chT || 0) - dt;
    if (this.chT < 0 && this.chunks) {
      this.chT = 0.5;
      const far = (this.drawDistance || 600) + 40;
      for (const m of this.chunks) {
        const bs = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
        m.visible = (bs.center.x - px) ** 2 + (bs.center.z - pz) ** 2 < (far + bs.radius) ** 2;
      }
      // отдельные объекты города (машины-декорации, вывески, двери)
      for (const o of this.props.children) o.visible = (o.position.x - px) ** 2 + (o.position.z - pz) ** 2 < far * far;
    }
    // дальние припаркованные машины не рисуем
    this.parkT = (this.parkT || 0) - dt;
    if (this.parkT < 0 && this.parked) {
      this.parkT = 0.7;
      for (const v of this.parked) v.group.visible = !!v.driver || v.kind !== 'parked' || (v.x - px) ** 2 + (v.z - pz) ** 2 < 200 * 200;
    }
    if (!this.pointLights.length) return;
    if (this.night < 0.3) {
      // Днём выключаем фонари один раз при переходе в светлую фазу.
      if (!this.pointLightsDayOff) {
        for (const l of this.pointLights) l.intensity = 0;
        this.pointLightsDayOff = true;
      }
      return;
    }
    this.pointLightsDayOff = false;
    this.plT = (this.plT || 0) - dt;
    if (this.plT > 0) return;
    this.plT = 0.5;
    const near = this.lamps
      .map((l) => [l, (l[0] - px) ** 2 + (l[1] - pz) ** 2])
      .sort((a, b) => a[1] - b[1]);
    this.pointLights.forEach((pl, i) => {
      const [x, z, ry] = near[i][0];
      // голова фонаря вынесена на 1.75 м над дорогой
      pl.position.set(x - Math.sin(ry) * 1.75, 6.8, z - Math.cos(ry) * 1.75);
      pl.intensity = 60 * this.night;
    });
  }

  buildHills() {
    // холмы вокруг города: сглаженные «бугры» с цветом по высоте
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
    const parts = [];
    const low = new THREE.Color('#58763f'), high = new THREE.Color('#7d8a6a'), rock = new THREE.Color('#8a857a');
    for (let i = 0; i < 30; i++) {
      const a = (i / 30) * Math.PI * 2 + rand(-0.05, 0.05);
      const r = HALF + rand(330, 520);
      const R = rand(120, 200), H = rand(50, 130);
      const g = smoothIco(1, 4);
      const pos = g.attributes.position;
      const col = new Float32Array(pos.count * 3);
      const ph = rand(0, 10);
      for (let k = 0; k < pos.count; k++) {
        let x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
        const n = 1 + 0.18 * Math.sin(x * 3 + ph) * Math.cos(z * 3 + ph) + 0.08 * Math.sin(x * 9 + z * 7);
        y = Math.max(y, -0.05);
        pos.setXYZ(k, x * R * n, y * H * n, z * R * n);
        const t = Math.min(1, Math.max(0, y));
        const c = low.clone().lerp(high, t).lerp(rock, Math.max(0, t - 0.6) * 1.5);
        c.toArray(col, k * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeVertexNormals();
      g.translate(Math.cos(a) * r, -2, Math.sin(a) * r);
      if (Math.cos(a) * r - R > -HALF) parts.push(g);
    }
    for (const g of parts) {
      const h = new THREE.Mesh(g, m);
      h.receiveShadow = false;
      this.scene.add(h);
    }
  }

  // Холм над районом Вексор-Хиллз с огромными буквами VEXORIUM — главный ориентир города.
  // Туман на него не действует (видно из любой точки), цвет заранее «подмешан» к дымке.
  buildLandmark() {
    const HX = 360, HZ = HALF + 300, R = 260, H = 175;
    const fogC = new THREE.Color('#b9cde0');
    const hillM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, fog: false });
    const g = smoothIco(1, 5);
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    const low = new THREE.Color('#5d7a43'), high = new THREE.Color('#8b8a63'), rock = new THREE.Color('#9a8f7c');
    const SX = R * 1.6, SZ = R * 0.8;
    const height = (dx, dz) => { const d = Math.hypot(dx / SX, dz / SZ); return d >= 1 ? 0 : H * Math.sqrt(1 - d * d); };
    for (let k = 0; k < pos.count; k++) {
      const x = pos.getX(k), z = pos.getZ(k);
      let y = Math.max(pos.getY(k), -0.05);
      const n = 1 + 0.04 * Math.sin(x * 7 + 1.3) * Math.cos(z * 6);
      pos.setXYZ(k, x * SX, y * H * n, z * SZ);
      const t = Math.min(1, y);
      const c = low.clone().lerp(high, t).lerp(rock, Math.max(0, t - 0.55) * 1.6).lerp(fogC, 0.38);
      c.toArray(col, k * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    g.translate(HX, -3, HZ);
    const hill = new THREE.Mesh(g, hillM);
    this.scene.add(hill);
    // буквы на южном склоне, повёрнуты к городу
    const word = 'VEXORIUM', step = 34, lw = 28, lh = 38;
    const letterM = [];
    const dz = -SZ * 0.72;
    for (let i = 0; i < word.length; i++) {
      const c = document.createElement('canvas');
      c.width = 192; c.height = 256;
      const x2 = c.getContext('2d');
      x2.fillStyle = '#ffffff';
      x2.font = 'bold 250px Arial, sans-serif';
      x2.textAlign = 'center'; x2.textBaseline = 'alphabetic';
      x2.fillText(word[i], 96, 236);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      const front = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4, fog: false, side: THREE.DoubleSide, color: '#f4f4f0' });
      const back = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.4, fog: false, side: THREE.DoubleSide, color: '#9fa6b0' });
      letterM.push(front);
      const lx = HX - (i - (word.length - 1) / 2) * step; // смотрим с юга на север: +X слева
      const hy = height(lx - HX, dz);
      const grp = new THREE.Group();
      const f = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), front);
      const b = new THREE.Mesh(new THREE.PlaneGeometry(lw, lh), back);
      b.position.z = -1.2;
      grp.add(b, f);
      // опоры
      const legM = new THREE.MeshBasicMaterial({ color: '#7b8088', fog: false });
      for (const ox of [-8, 8]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.9, 14, 0.9), legM); leg.position.set(ox, -lh / 2 - 2, -2.2); grp.add(leg); }
      grp.position.set(lx, hy - 8 + lh / 2, HZ + dz);
      grp.rotation.set(-0.32, Math.PI, 0);
      grp.rotation.order = 'YXZ';
      grp.rotation.y = Math.PI;
      this.scene.add(grp);
    }
    this.landmark = { hillM, letterM };
    this.districtLabels = [
      ['МАЯК', -659, 0], ['КРАСНЫЙ ПЕРЕВАЛ', 240, -650],
      ['ДАУНТАУН', 0, 0], ['ВЕКСОР-ХИЛЛЗ', 468, 468], ['ПРОМЗОНА', -468, 450], ['ПРОМЗОНА', 470, -470],
      ['СТАРЫЙ ГОРОД', -420, -420], ['ПАЛЬМОВЫЙ БУЛЬВАР', -440, 60], ['ЗАРЕЧЬЕ', 440, 40], ['СЕВЕРНЫЙ КВАРТАЛ', 0, -470], ['ЮЖНЫЙ КВАРТАЛ', -60, 470],
    ];
  }

  flushBuckets() {
    this.chunks = this.chunks || [];
    for (const [key, list] of Object.entries(this.buckets)) {
      const name = key.split('@')[0];
      const mesh = new THREE.Mesh(mergeGeos(list), this.mats[name]);
      this.chunks.push(mesh);
      mesh.receiveShadow = true;
      if (name.startsWith('f') || name.startsWith('h') || name === 'brick') mesh.castShadow = true;
      this.scene.add(mesh);
    }
    this.buckets = {};
  }

  setNight(k) {
    // Не трогаем сотни материалов, если освещение почти не изменилось.
    if (this.night != null && Math.abs(this.night - k) < 0.004) return;
    this.night = k;
    for (const m of this.nightMats) m.emissiveIntensity = k * 1.4;
    for (const m of this.lampMats || []) if (!/Fire/.test(m.name)) m.emissiveIntensity = 0.2 + k * 8;
    // ориентир без тумана: ночью холм темнеет, буквы — в подсветке прожекторов
    if (this.landmark) {
      this.landmark.hillM.color.setScalar(1 - k * 0.8);
      for (const m of this.landmark.letterM) m.color.setScalar(1 - k * 0.25);
    }
  }

  // Предрендер миникарты
  buildMinimap() {
    const S = 2048, scale = S / (HALF * 2 + 120);
    this.mapScale = scale;
    this.mapSize = S;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    const P = (v) => (v + HALF + 60) * scale;
    g.fillStyle = '#4a6b3a'; g.fillRect(0, 0, S, S);
    g.fillStyle = '#daae73';
    g.fillRect(0, 0, S, P(-HALF));
    g.fillRect(0, 0, P(-HALF), S);
    g.fillStyle = '#2785a4';
    for (let row = 0; row < S; row++) g.fillRect(0, row, P(shore(row / scale - HALF - 60)), 1);
    g.fillStyle = '#b17d55';
    for (const z of piers) g.fillRect(0, P(z - 5), 28 * scale, 10 * scale);
    g.strokeStyle = '#2d2f33'; g.lineWidth = 10 * scale;
    for (const { at, north } of routes) {
      g.beginPath();
      for (let t = -HALF; t <= HALF; t += 6) {
        if (north) g.lineTo(P(-t), P(at(t)));
        else g.lineTo(P(at(t)), P(t));
      }
      for (const t of exits) {
        if (north) { g.moveTo(P(-t), P(at(t))); g.lineTo(P(-t), P(-HALF)); }
        else { g.moveTo(P(at(t)), P(t)); g.lineTo(P(-HALF), P(t)); }
      }
      g.stroke();
    }
    g.fillStyle = '#2d2f33';
    for (let i = 0; i <= N; i++) {
      g.fillRect(P(roadLine(i) - ROAD / 2), P(-HALF - 7), ROAD * scale, (HALF * 2 + 14) * scale);
      g.fillRect(P(-HALF - 7), P(roadLine(i) - ROAD / 2), (HALF * 2 + 14) * scale, ROAD * scale);
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const d = this.district(i, j);
      g.fillStyle = ['residential', 'park', 'park2', 'villa', 'mafia'].includes(d) ? '#6f9a52' : ['mine', 'army', 'camp'].includes(d) || d.startsWith('gang') ? '#8a7356' : '#9d9a92';
      g.fillRect(P(blockCenter(i) - LOT / 2), P(blockCenter(j) - LOT / 2), LOT * scale, LOT * scale);
    }
    g.fillStyle = '#277d80';
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      if (this.district(i, j) === 'park2') g.fillRect(P(blockCenter(i) - 9), P(blockCenter(j) - 16), 18 * scale, 32 * scale);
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
  '4,6': 'gang_north',
  '11,11': 'gang_south',
  '6,10': 'camp',
  '7,7': 'cityhall',
  '8,7': 'bank',
  '6,8': 'shop',
  '10,5': 'shop',
  '8,9': 'gas',
  '5,9': 'gas',
  '9,8': 'dealer',
  '6,7': 'school',
  '8,8': 'hospital',
  '7,8': 'park',
  '9,7': 'police',
  '7,9': 'station',
  '4,11': 'warehouse',
  '11,4': 'mine',
  '9,10': 'taxi',
  '5,5': 'delivery',
  '9,6': 'fbi',
  '7,6': 'gov',
  '6,6': 'news',
  '8,6': 'casino',
  '10,8': 'fire',
  '14,1': 'army',
  '13,13': 'mafia',
  '2,13': 'gang_east',
  '3,3': 'hospital',
  '12,9': 'shop',
  '3,9': 'shop',
  '12,12': 'gas',
  '2,5': 'gas',
  '13,6': 'gas',
  '10,12': 'bank',
  '10,10': 'arena',
  '3,6': 'garbage',
  '12,7': 'busdepot',
  '13,12': 'garden',
};
