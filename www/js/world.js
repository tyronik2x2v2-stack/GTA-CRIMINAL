// Генерация города: дороги, кварталы, здания, точки интереса, коллизии и карта.
import * as THREE from '../lib/three.module.min.js';
import * as TX from './textures.js';
import { mat, makeCar, CAR_COLORS } from './models.js';
import { A, propParts } from './assets.js';
import { mergeVertices } from '../lib/addons/utils/BufferGeometryUtils.js';

function smoothIco(r, d) {
  const g = new THREE.IcosahedronGeometry(r, d);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  return mergeVertices(g);
}
import { G, rand, randi, pick } from './state.js';

import { N, CELL, HALF, BORDER, AREAS, address, blockIndex, areaAt, core, blockCenter, roadLine } from './districts.js';
export { N, CELL, HALF, blockCenter, roadLine };
export const LOT = 64;        // размер квартала
export const ROAD = 14;       // ширина дороги
export const SIDEWALK_H = 0.2;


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
    // Целое число окон по ширине, чтобы рамы не обрывались на углах.
    const columns = Math.max(1, Math.round(len * 4 / uScale));
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * columns / 4, (uv.getY(i) * h + vOff) / vScale);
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
// Изогнутые перистые листья на общем стволе из props.glb.
// Одна текстура с вырезами вместо отдельной геометрии для каждой доли.
function palmCrown() {
  const [c, ctx] = cvs(128, 256);
  ctx.fillStyle = '#99ad47';
  ctx.fillRect(62, 0, 4, 256);
  for (let i = 0; i < 30; i++) {
    const y = i * 8;
    const w = 58 * Math.sin((i + 1) / 32 * Math.PI) ** 0.6;
    for (const side of [-1, 1]) {
      ctx.fillStyle = ['#4e842f', '#739b39', '#528831', '#759638'][i % 4];
      ctx.beginPath();
      ctx.moveTo(64, y + 12);
      ctx.quadraticCurveTo(64 + w * side, y - 2, 64 + w * side, y - 32);
      ctx.lineTo(64, y - 2);
      ctx.fill();
    }
  }
  const blades = [];
  for (let i = 0; i < 18; i++) {
    const tier = i % 3, length = 3.4 - tier * 0.5;
    const leaf = new THREE.PlaneGeometry(1, 1, 2, 5);
    const p = leaf.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const t = p.getY(j) + 0.5, x = p.getX(j);
      p.setXYZ(j, x * 1.22, t * (2 + tier * 1.55 - 3.7 * t) - Math.abs(x) * 0.54, t * length);
    }
    leaf.computeVertexNormals();
    blades.push(leaf.rotateY(i * 2.4).translate(0.4, 7.48, 0));
  }
  const material = new THREE.MeshLambertMaterial({ map: ctex(c), emissive: '#1b290c', side: THREE.DoubleSide, alphaTest: 0.42 });
  return { geometry: mergeGeos(blades), material, matrix: new THREE.Matrix4() };
}

const SHOP_NAMES = ['КИНО   ★   О Р Б И Т А   ★   КИНО', 'КАССЕТА', 'ВИНИЛ  45', 'СЁРФ-КЛУБ', 'МОТОРС', 'РАДИО  98.2', 'ПАЛЬМА', 'СТУДИЯ  7'];
function shopAtlas() {
  const [canvas, ctx] = cvs(768, 128 * SHOP_NAMES.length);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  SHOP_NAMES.forEach((name, i) => {
    const y = i * 128;
    ctx.fillStyle = i % 2 ? '#083739' : '#381d35';
    ctx.fillRect(0, y, 768, 128);
    ctx.strokeStyle = i % 2 ? '#62f4dc' : '#ff725f';
    ctx.lineWidth = 5;
    ctx.strokeRect(9, y + 9, 750, 110);
    ctx.font = 'italic 900 88px sans-serif';
    ctx.fillStyle = '#f15e47';
    ctx.fillText(name, 388, y + 72, 684);
    ctx.fillStyle = '#fff0ba';
    ctx.fillText(name, 384, y + 66, 684);
  });
  return ctex(canvas);
}

// Два вида витрин. Интерьер и отражения на стекле запечены в один атлас.
function windowAtlas() {
  const [c, g] = cvs(1024, 512);
  const rect = (color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const glass = g.createLinearGradient(0, 0, 0, 256);
  glass.addColorStop(0, '#132331');
  glass.addColorStop(0.65, '#476075');
  glass.addColorStop(1, '#17232e');
  for (const diner of [false, true]) {
    g.save();
    if (diner) g.translate(0, 256);
    rect(glass, 0, 0, 1024, 256);
    const bays = diner ? 8 : 6;
    const w = 1024 / bays;
    for (let i = 0; i < bays; i++) {
      const x = (i + 0.5) * w;
      rect('#141722', x - 2, 0, 4, 44);
      rect('#ffba65', x - 23, 40, 46, 11);
      rect('#fff6cd', x - 33, 51, 66, 6);
      if (diner) {
        rect('#812d37', x - 56, 148, 112, 62);
        rect('#dd654f', x - 56, 143, 112, 8);
        rect('#262b34', x - 5, 178, 10, 65);
        rect('#ffe5bc', x - 48, 174, 96, 8);
        rect('#c93228', x + 13, 155, 8, 19);
      } else if (i === 2 || i === 3) {
        rect('#15212a', x - 80, 68, 160, 188);
        rect('#56717a', x - 73, 75, 146, 174);
        rect('#ffe1ae', x + (i === 2 ? 48 : -55), 140, 7, 40);
      } else {
        rect('#ffdb98', x - 45, 78, 90, 123);
        rect('#172038', x - 41, 82, 82, 115);
        g.fillStyle = i % 2 ? '#ff5a43' : '#26cabc';
        g.beginPath(); g.arc(x, 126, 31, 0, Math.PI * 2); g.fill();
        rect('#fde7af', x - 34, 167, 68, 6);
        rect('#fde7af', x - 22, 181, 44, 3);
      }
    }
    g.transform(1, 0, -0.5, 1, 0, 0);
    for (let x = 0; x < 1200; x += 265) {
      rect('#bdeaff24', x, 0, 40, 256);
      rect('#bdeaff24', x + 52, 0, 9, 256);
    }
    g.restore();
  }
  return ctex(c);
}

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
    this.waterAreas = [];
    this.rotors = [];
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
    const CH = 4 * CELL, last = Math.ceil(N / 4) - 1;
    for (const g of Array.isArray(geo) ? geo : [geo]) {
      if (!g.boundingBox) g.computeBoundingBox();
      const b = g.boundingBox;
      const ci = Math.max(0, Math.min(last, Math.floor(((b.min.x + b.max.x) / 2 + HALF) / CH)));
      const cj = Math.max(0, Math.min(last, Math.floor(((b.min.z + b.max.z) / 2 + HALF) / CH)));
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

  district(i, j) {
    const area = areaAt(i, j);
    if (area) {
      if (i === area.i + 1 && j === area.j) return 'gas';
      if (i === area.i - 1 && j === area.j) return 'shop';
      return area.id;
    }
    const bx = i - BORDER, bz = j - BORDER;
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
    // Сначала старые кварталы в исходном порядке: ID домов, точек и магазинов не меняются.
    for (const center of [true, false]) {
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
        if (core(i, j) === center) this.buildBlock(i, j);
      }
    }
    this.buildLamps();
    this.buildTrees();
    this.buildHills();
    this.buildLandmark();
    this.flushBuckets();
    this.buildProps();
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
    this.mats.lagoon = std({ color: '#287878' });
    this.mats.coral = std({ color: '#d95943' });
    this.mats.neon = std({ color: '#ff8554', emissive: '#ff4519' });
    const windows = windowAtlas();
    this.mats.display = std({ map: windows, emissiveMap: windows, emissive: '#fff2dd', roughness: 0.36 });
    this.nightMats.push(this.mats.display);
    const signs = shopAtlas();
    this.mats.retro = std({ map: signs, emissiveMap: signs, emissive: '#ffffff' });
    // Все адресные таблички используют одну текстуру.
    const [atlas, ctx] = cvs(N * 80, N * 40);
    ctx.textBaseline = 'middle'; ctx.textAlign = 'center'; ctx.font = 'bold 29px Arial';
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = i * 80, y = j * 40;
      ctx.fillStyle = '#124354'; ctx.fillRect(x, y, 80, 40);
      ctx.fillStyle = ctx.strokeStyle = '#efffff'; ctx.strokeRect(x + 3, y + 3, 74, 34);
      ctx.fillText(address(blockCenter(i), blockCenter(j)), x + 40, y + 21);
    }
    this.mats.address = new THREE.MeshBasicMaterial({ map: ctex(atlas) });
    const [cells, grid] = cvs(512, 128);
    grid.fillStyle = '#172844'; grid.fillRect(0, 0, 512, 128);
    grid.strokeStyle = '#718cb1';
    for (let x = 0; x < 512; x += 32) for (let y = 0; y < 128; y += 32) grid.strokeRect(x, y, 32, 32);
    grid.strokeStyle = '#afc9e0'; grid.lineWidth = 5; grid.strokeRect(0, 0, 512, 128);
    this.mats.solar = std({ map: ctex(cells), metalness: 0.6, roughness: 0.26 });
    this.mats.beacon = std({ color: '#fff1b4', emissive: '#ffc45a', emissiveIntensity: 2.5 });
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
      this.bucket('store', wallsGeo(x, z, w, d, sh, y0, 3.5, 0, 16, sh * 4));
      this.bucket(matName, wallsGeo(x, z, w, d, h - sh, y0 + sh));
      // карниз над витринами
      this.bucket('cornice', boxGeo(x, y0 + sh, z, w + 0.5, 0.35, d + 0.5));
    } else {
      this.bucket(matName, wallsGeo(x, z, w, d, h, y0));
    }
    if (!isHouse) {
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

  // Импортированная архитектура GLB: единый масштаб по высоте, основание на уровне тротуара.
  addBuildingModel(key, x, z, targetHeight, rotation = 0) {
    const source = A.city[key]?.scene;
    if (!source) return null;
    const model = source.clone(true);
    model.rotation.y = rotation;
    model.updateMatrixWorld(true);
    let bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    if (!Number.isFinite(size.y) || size.y < 0.001) return null;
    model.scale.setScalar(targetHeight / size.y);
    model.updateMatrixWorld(true);
    bounds.setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.set(x - center.x, SIDEWALK_H - bounds.min.y, z - center.z);
    model.updateMatrixWorld(true);
    bounds.setFromObject(model);
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = this.quality !== 'low';
      o.receiveShadow = true;
      o.frustumCulled = true;
    });
    this.props.add(model);
    this.addCollider(bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z, 'bld');
    return model;
  }

  // Статичная выставочная машина: декоративная модель, не заменяет управляемый транспорт.
  addShowroomCar(x, z, targetLength = 4.4, rotation = 0.5) {
    const source = A.city.car_black?.scene;
    if (!source) return null;
    const model = source.clone(true);
    model.rotation.y = rotation;
    model.updateMatrixWorld(true);
    let bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const longSide = Math.max(size.x, size.z);
    if (!Number.isFinite(longSide) || longSide < 0.001) return null;
    model.scale.setScalar(targetLength / longSide);
    model.updateMatrixWorld(true);
    bounds.setFromObject(model);
    const center = bounds.getCenter(new THREE.Vector3());
    model.position.set(x - center.x, SIDEWALK_H - bounds.min.y, z - center.z);
    model.updateMatrixWorld(true);
    bounds.setFromObject(model);
    model.traverse((o) => {
      if (o.isMesh) { o.castShadow = this.quality !== 'low'; o.receiveShadow = true; }
    });
    this.props.add(model);
    this.addCollider(bounds.min.x, bounds.min.z, bounds.max.x, bounds.max.z, 'prop');
    return model;
  }

  // Уличные объекты вдоль тротуара квартала: фонари, урны, гидранты, скамейки
  streetProps(cx, cz) {
    const o = LOT / 2 - 0.75;
    const edges = [[0, o, Math.PI], [0, -o, 0], [o, 0, -Math.PI / 2], [-o, 0, Math.PI / 2]];
    const i = blockIndex(cx), j = blockIndex(cz);
    for (const [ex, ez, ry] of edges) {
      const board = new THREE.PlaneGeometry(2.5, 1.25), uv = board.attributes.uv;
      for (let n = 0; n < uv.count; n++) uv.setXY(n, (i + uv.getX(n)) / N, 1 - (j + 1 - uv.getY(n)) / N);
      this.bucket('address', board.rotateY(ry + Math.PI).translate(cx + (ex ? ex * 1.006 : 20), 3.5, cz + (ez ? ez * 1.006 : 20)));
      for (const t of core(i, j) ? [-20, 20] : [20]) {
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

  // Повторяющиеся объекты окраин попадают в те же чанки, что и центр.
  buildOutskirts(i, j, cx, cz, area) {
    const Y = SIDEWALK_H;
    const landmark = area.i === i && area.j === j;
    const variant = (i * 13 + j * 7 + i * j * 3) % 11;
    const box = (m, x, y, z, w, h, d) => this.bucket(m, boxGeo(cx + x, Y + y, cz + z, w, h, d));
    const solid = (x, z, w, d, tag = 'prop') =>
      this.addCollider(cx + x - w / 2, cz + z - d / 2, cx + x + w / 2, cz + z + d / 2, tag);
    const cylinder = (m, x, z, base, r1, r2, height) => {
      const g = new THREE.CylinderGeometry(r2, r1, height, 20);
      this.bucket(m, g.translate(cx + x, Y + base + height / 2, cz + z));
    };
    const basin = (x, z, w, d) => {
      this.bucket('water', groundPlane(cx + x, cz + z, w, d, Y + 0.04, 1, 1));
      this.waterAreas.push({ x: cx + x, z: cz + z, w, d });
      solid(x, z, w, d, 'water');
      for (const k of [-1, 1]) {
        box('stStone', x + k * w / 2, 0.16, z, 0.32, 0.32, d);
        box('stStone', x, 0.16, z + k * d / 2, w, 0.32, 0.32);
      }
    };
    const base = { harbor: 'concrete', wind: 'grass', solar: 'dirt', lagoon: 'plaza' };
    this.lotBase(cx, cz, base[area.id]);
    if (landmark) {
      const p = this.poi('tour', area.landmark, cx, cz + 24, area.color, area.icon);
      p.area = area;
      this.bucket('platform', groundPlane(cx, cz + 20, 9, 18, Y + 0.035, 2, 4));
      for (const k of [-1, 1]) {
        box('lagoon', 4.45 * k, 0.04, 20, 0.14, 0.02, 18);
        for (const z of [13, 26]) {
          cylinder('metal', k * 5.5, z, 0, 0.23, 0.18, 0.9);
          cylinder('beacon', k * 5.5, z, 0.9, 0.18, 0.18, 0.18);
          solid(k * 5.5, z, 0.46, 0.46);
        }
      }
      this.sign(area.landmark.toUpperCase(), cx, Y + 4.6, cz + 19, 0, 14, 1.9, '#13475b');
      for (const k of [-1, 1]) {
        box('metal', k * 6, 2.05, 19, 0.18, 4.1, 0.18);
        solid(k * 6, 19, 0.2, 0.2);
        this.bench(cx + k * 12, cz + 19, 0);
      }
    }
    if (area.id === 'harbor') {
      if (landmark || variant < 4) {
        basin(-10, -7, 32, 32);
        // Портальный кран, кабина и груз на тросах.
        for (const x of [-23, 4]) {
          box('coral', x, 10, 0, 1.6, 20, 2);
          box('metal', x, 1, 0, 3, 2, 4);
        }
        box('coral', -5, 20, 0, 42, 2, 2.5);
        box('stGlass', 9, 17.2, 0, 4, 4, 3);
        box('metal', 9, 15.35, 0, 4.4, 0.45, 3.4);
        for (const x of [7, 9, 11]) box('coral', x, 17.3, 1.5, 0.18, 3.6, 0.18);
        if (landmark) {
          for (let x = -24; x <= 14; x += 2) {
            box('metal', x, 21.6, 1, 0.09, 1.2, 0.09);
            if (x < 6) box('yellowLine', x, 0.035, 10, 1.15, 0.03, 0.45);
          }
          box('metal', -5, 22.2, 1, 38, 0.1, 0.1);
        }
        for (const x of [-14, -6]) box('metal', x, 14, 0, 0.1, 10, 0.1);
        box('lagoon', -10, 8, 0, 11, 3.2, 3);
      } else this.hangar(cx - 10, cz - 5, 30, 38, 12 + variant);
      for (let row = 0; row < 4; row++) {
        const h = 1 + (row + variant) % 3;
        for (let n = 0; n < h; n++) {
          box(['coral', 'lagoon', 'hangar'][(row + n + i) % 3], 17, 1.5 + n * 3, row * 9 - 18, 14, 2.96, 4);
        }
        if (landmark) {
          const z = row * 9 - 18;
          for (let x = 10; x <= 24; x++) box('metal', x, 1.5 * h, z + 2, 0.09, 3 * h, 0.12);
          for (let n = 0; n <= h; n++) box('metal', 17, 3 * n, z + 2, 14, 0.1, 0.12);
        }
        solid(17, row * 9 - 18, 14, 4, 'bld');
      }
    } else if (area.id === 'wind') {
      if (landmark || variant % 3 === 1) {
        const h = 25 + variant;
        cylinder('cornice', 0, -4, 0, 1.7, 0.65, h);
        solid(0, -4, 3.4, 3.4);
        box('stStone', 0, h, -4, 2.1, 2, 4);
        if (landmark) {
          cylinder('platform', 0, -4, 0, 6, 6, 0.16);
          box('platform', 0, 0.035, 6, 5, 0.04, 11);
          box('metal', 0, 1.55, -2.4, 1.4, 2.9, 0.3);
          for (const k of [-1, 1]) {
            for (let z = -18; z <= 10; z += 4) box('sleeper', k * 10, 0.7, z, 0.24, 1.4, 0.24);
            for (const y of [0.55, 1.15]) box('sleeper', k * 10, y, -4, 0.18, 0.16, 28);
            solid(k * 10, -4, 0.25, 28);
          }
        }
        const blades = [];
        for (let n = 0; n < 3; n++) {
          const blade = new THREE.CylinderGeometry(0.12, 0.8, 16, 6);
          blade.scale(1, 1, 0.4).translate(0, 8, 0).rotateZ(n * Math.PI * 2 / 3);
          blades.push(blade);
        }
        const rotor = new THREE.Mesh(mergeGeos(blades), this.mats.cornice);
        rotor.position.set(cx, Y + h, cz - 1.7);
        rotor.rotation.z = variant;
        this.rotors.push(rotor);
        this.props.add(rotor);
        cylinder('coral', 0, -4, 2, 1.68, 1.65, 1.2);
      } else if (variant < 5) this.hangar(cx, cz - 6, 26, 31, 8);
      for (let n = 0; n < 9; n++) {
        const x = (n % 2 ? 1 : -1) * (15 + (n * 7 + variant) % 12);
        this.trees.push([cx + x, cz - 25 + n * 5]);
      }
    } else if (area.id === 'solar') {
      if (landmark) {
        cylinder('stStone', 0, -5, 0, 15, 15, 10);
        cylinder('lagoon', 0, -5, 9, 15.5, 15.5, 2);
        cylinder('stGlass', 0, -5, 4, 15.1, 15.1, 3.5);
        for (let n = 0; n < 20; n++) {
          const a = Math.PI * n / 10;
          box('metal', 15 * Math.sin(a), 5.75, -5 + 15 * Math.cos(a), 0.34, 3.7, 0.34);
        }
        box('metal', 0, 2, 10, 5, 4, 0.45);
        for (const x of [-1.12, 1.12]) box('stGlass', x, 1.9, 10.25, 2.05, 3.6, 0.16);
        box('lagoon', 0, 4, 11, 7, 0.4, 3);
        box('platform', 0, 0.04, 10.5, 9, 0.04, 1.1);
        const dome = new THREE.SphereGeometry(14, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2);
        this.bucket('cornice', dome.translate(cx, Y + 11, cz - 5));
        solid(0, -5, 30, 30, 'bld');
        for (const [r, len, offset, m] of [[2, 21, 10, 'hangar'], [2.4, 1.4, 20, 'metal'], [2, 1.6, 20, 'stGlass']]) {
          const tube = new THREE.CylinderGeometry(r, r, len, 16);
          this.bucket(m, tube.translate(0, offset, 0).rotateX(0.92).translate(cx, Y + 13, cz - 5));
        }
      } else if (variant < 3) {
        this.building(cx - 6, cz - 6, 32, 23, 7 + variant * 3, 'brick');
        this.crates(cx + 18, cz + 12, 6);
      } else {
        for (let row = -2; row <= 2; row++) {
          for (const x of [-12, 12]) {
            const panel = new THREE.BoxGeometry(21, 0.22, 6.5);
            this.bucket('solar', panel.rotateX(0.36).translate(cx + x, Y + 2.2, cz + row * 10));
            box('metal', x, 1.1, row * 10, 0.25, 2.2, 0.25);
            solid(x, row * 10, 21, 6.2);
          }
        }
      }
    } else {
      if (landmark) {
        for (let n = 0; n < 6; n++) cylinder(n % 2 ? 'coral' : 'cornice', 0, -5, n * 5, 6 - n * 0.5, 5.5 - n * 0.5, 5);
        cylinder('metal', 0, -5, 30, 4.7, 4.7, 1);
        cylinder('beacon', 0, -5, 31, 3, 3, 4);
        cylinder('coral', 0, -5, 35, 4, 0, 4);
        for (let n = 0; n < 12; n++) {
          const a = Math.PI * n / 6;
          box('metal', 3 * Math.sin(a), 33, -5 + 3 * Math.cos(a), 0.2, 4, 0.2);
          box('metal', 4.5 * Math.sin(a), 31.65, -5 + 4.5 * Math.cos(a), 0.1, 1.3, 0.1);
        }
        const rail = new THREE.TorusGeometry(4.5, 0.08, 5, 24);
        this.bucket('metal', rail.rotateX(Math.PI / 2).translate(cx, Y + 32.3, cz - 5));
        box('lagoon', 0, 2, 0.95, 2.8, 4, 0.3);
        for (const y of [7, 13, 18, 24, 28]) {
          box('metal', 0, y, 1 - y * 0.1, 1.6, 2.1, 0.28);
          box('stGlass', 0, y, 1.16 - y * 0.1, 1.25, 1.7, 0.12);
        }
        solid(0, -5, 12, 12, 'bld');
        for (const k of [-1, 1]) basin(17 * k, -7, 15, 32);
      } else if (variant < 6) {
        basin(0, -5, 40, 34);
        for (const x of [-15, 0, 15]) {
          cylinder('sleeper', x, 19, 0, 0.12, 0.12, 3);
          cylinder(x ? 'coral' : 'lagoon', x, 19, 3, 3, 0.2, 1);
          solid(x, 19, 0.25, 0.25);
          this.bench(cx + x, cz + 17, Math.PI);
        }
      } else {
        this.building(cx, cz - 10, 40, 25, 10.5 + 3.5 * (variant - 6), 'f2', Y, true, { store: true });
        box('lagoon', 0, 4.3, 4, 40, 0.32, 4);
        this.retroSign(6, cx, Y + 5.2, cz + 5.9, 1, 11);
        basin(0, 16, 25, 9);
      }
      for (const x of [-25, 25]) for (const z of [-21, 0, 20]) this.prop('palm', cx + x, Y, cz + z, z, 1.25, 0.3);
    }
  }

  buildBlock(i, j) {
    const cx = blockCenter(i), cz = blockCenter(j);
    const d = this.district(i, j);
    const area = areaAt(i, j);
    if (area && d === area.id) return this.buildOutskirts(i, j, cx, cz, area);
    const bx = i - BORDER, bz = j - BORDER;
    const pal = (k) => 'f' + k;
    const front = cz + LOT / 2 - 3; // южная кромка тротуара (точка входа)

    switch (d) {
      case 'downtown': {
        this.lotBase(cx, cz, 'concrete');
        if (bx === 9 && bz === 9 && A.city.building_nyc?.scene && A.city.building_japanese?.scene) {
          // Два разных фасада в центре города; масштаб подогнан под квартал без искажения пропорций.
          this.addBuildingModel('building_nyc', cx - 12.5, cz - 2, 42, 0);
          this.addBuildingModel('building_japanese', cx + 12.5, cz - 2, 36, 0.08);
        } else {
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
        }
        break;
      }
      case 'midrise': {
        if (bx === 7 && bz === 10) {
          this.cinemaBlock(cx, cz);
          break;
        }
        this.lotBase(cx, cz, 'concrete');
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          if (Math.random() < 0.2) { this.parkingLot(cx + sx * 14, cz + sz * 14); continue; }
          const x = cx + sx * 14, z = cz + sz * 14, w = rand(20, 25), depth = rand(20, 25);
          this.building(x, z, w, depth, rand(10, 28), pal(randi(0, 5)), SIDEWALK_H, true, { store: true });
          const face = z + sz * depth / 2;
          const row = 2 + (bx * 3 + bz * 5 + sx + 2 * sz) % (SHOP_NAMES.length - 2);
          this.bucket(row % 2 ? 'lagoon' : 'coral', boxGeo(x, 3.55, face + sz, w - 1, 0.4, 2.2));
          this.retroSign(row, x, 4.05, face + sz * 2.12, sz, 8);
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
          this.porch(hx, hz, sz, dd, (bx + bz + sx * sz) % 3 ? 'lagoon' : 'coral');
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
        break;
      }
      case 'bank': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 6, 38, 28, 22, 'f2');
        this.sign('БАНК', cx, SIDEWALK_H + 18, cz + 8.1, 0, 12, 3, '#1a7a3a');
        this.poi('bank', 'Банк', cx, cz + 11, '#3ddc84', '$');
        this.atm(cx + 22, front - 1);
        for (const px of [-12, 12]) this.prop('planter', cx + px, SIDEWALK_H, cz + 14, 0, 1, 0.7);
        break;
      }
      case 'shop': {
        this.lotBase(cx, cz, 'concrete');
        this.building(cx, cz - 8, 30, 20, 6, 'f1');
        this.building(cx + 22, cz - 20, 12, 14, 20, 'f3');
        this.sign('24/7 МАГАЗИН', cx, SIDEWALK_H + 4.6, cz + 2.1, 0, 14, 2.5, '#c0392b');
        this.poi('shop', area ? 'Магазин 24/7 · ' + area.name : 'Магазин 24/7', cx, cz + 6, '#ff6b6b', '🛒');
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
        this.poi('gas', area ? 'Заправка АЗС · ' + area.name : 'Заправка', cx + 6, cz + 14, '#ffa94d', '⛽');
        break;
      }
      case 'dealer': {
        this.lotBase(cx, cz, 'plaza');
        this.building(cx, cz - 18, 44, 18, 9, 'f5');
        this.sign('АВТОСАЛОН', cx, SIDEWALK_H + 7.5, cz - 8.9, 0, 18, 2.6, '#222');
        const models = ['rally', 'sedan', 'roadster', 'safari', 'sport'];
        models.forEach((m, i) => {
          const car = makeCar(m, CAR_COLORS[i * 2 % CAR_COLORS.length]);
          car.group.position.set(cx - 22 + i * 11, SIDEWALK_H, cz + 4);
          car.group.rotation.y = 0.5;
          this.props.add(car.group);
          this.addCollider(cx - 24 + i * 11, cz + 1.5, cx - 20 + i * 11, cz + 6.5, 'prop');
        });
        this.addShowroomCar(cx + 1, cz + 18, 4.4, 0.18);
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
        for (let i = 0; i < 12; i++) this.trees.push([cx + rand(-26, 26), cz + rand(-26, 26)]);
        for (const a of [0, 2]) this.bench(cx + Math.cos(a) * 6, cz + Math.sin(a) * 6, a);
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
  // Квартал напротив вокзала. Фасады обращены на север, к площади.
  cinemaBlock(cx, cz) {
    this.lotBase(cx, cz, 'plaza');
    const Y = SIDEWALK_H;
    const box = (name, x, y, z, w, h, d) => this.bucket(name, boxGeo(cx + x, Y + y, cz + z, w, h, d));
    const windowFront = (x, y, z, w, h, diner, angle = Math.PI) => {
      const plane = new THREE.PlaneGeometry(w, h);
      const uv = plane.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setY(i, (uv.getY(i) + (diner ? 0 : 1)) / 2);
      this.bucket('display', plane.rotateY(angle).translate(cx + x, Y + y, cz + z));
    };
    // Зал и ступенчатые пилоны по сторонам входа
    this.building(cx + 12, cz + 1, 27, 38, 12, 'stStone', Y, true, { store: false, bare: true });
    for (const s of [-1, 1]) {
      box('lagoon', 12 + s * 10, 7, -18.3, 4, 14, 0.8);
      for (let i = -1; i <= 1; i++) {
        const h = 16 - Math.abs(i) * 1.5;
        box('cornice', 12 + s * 10 + i, h / 2, -18.8, 0.5, h, 0.45);
        box('neon', 12 + s * 10 + i, h / 2 + 2, -19.06, 0.1, h - 4, 0.09);
      }
    }
    windowFront(12, 2, -18.18, 14.4, 4, false);
    for (let i = -3; i <= 3; i++) box('metal', 12 + i * 2.4, 2, -18.23, 0.14, 4, 0.18);
    box('lagoon', 12, 4.7, -20.6, 17, 1.6, 5.5);
    for (const y of [4, 5.4]) box('neon', 12, y, -20.6, 17.2, 0.14, 5.7);
    this.retroSign(0, cx + 12, Y + 4.7, cz - 23.38, -1, 15);
    // Полосатый закат над козырьком
    for (let i = -4; i <= 4; i++) {
      const width = 2 * Math.sqrt(9 - (i * 0.64) ** 2);
      box('neon', 12, 8.9 + i * 0.64, -18.15, width, 0.42 + i * 0.04, 0.2);
    }
    // Закусочная с панорамным остеклением, навесом и парковкой
    this.building(cx - 14, cz - 7, 21, 16, 4.8, 'store', Y, true, { store: false });
    box('lagoon', -14, 1.9, -7, 21.2, 3.8, 16.2);
    windowFront(-14, 2, -15.23, 20, 2.6, true);
    for (let i = -4; i <= 4; i++) box('cornice', -14 + i * 2.5, 2, -15.27, 0.12, 2.8, 0.12);
    windowFront(-24.73, 2, -7, 15.6, 2.6, true, -Math.PI / 2);
    box('coral', -14, 4.1, -7, 24, 0.85, 20);
    for (const y of [3.8, 4.4]) box('neon', -14, y, -7, 24.1, 0.12, 20.1);
    box('lagoon', -14, 5.7, -16, 13, 2.5, 0.35);
    this.retroSign(1, cx - 14, Y + 5.7, cz - 16.19, -1, 12);
    this.parkingLot(cx - 14, cz - 23);
    this.parkingLot(cx - 14, cz + 10);
    for (const x of [-26, -3, 23, 27]) this.prop('palm', cx + x, Y, cz - 27, x, 1.25 + 0.2 * Math.sin(x), 0.32);
    for (const z of [-12, 0, 12, 23]) this.prop('palm', cx - 27, Y, cz + z, z, 1.3, 0.32);
    for (const x of [-21, -13, -5]) this.bench(cx + x, cz + 21, Math.PI);
  }

  // Одна текстура для всех вывесок, одна строка атласа на заведение.
  retroSign(row, x, y, z, direction, width) {
    const g = new THREE.PlaneGeometry(width, width / (row === 0 ? 14 : 6));
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / SHOP_NAMES.length);
    if (direction < 0) g.rotateY(Math.PI);
    this.bucket('retro', g.translate(x, y, z));
  }

  porch(x, z, side, depth, trim) {
    const front = z + side * depth / 2;
    const Y = SIDEWALK_H;
    const box = (name, dx, y, offset, w, h, d) =>
      this.bucket(name, boxGeo(x + dx, Y + y, front + side * offset, w, h, d));
    box('cornice', 0, 1.4, 0.025, 3.6, 2.8, 0.09);
    box('sleeper', 0, 1.2, 0.095, 1.45, 2.4, 0.08);
    box('stGlass', 0, 1.76, 0.15, 0.95, 0.72, 0.04);
    box('cornice', 0, 2.85, 1.45, 5.8, 0.22, 3);
    box(trim, 0, 3.02, 1.45, 6, 0.2, 3.2);
    for (const k of [-1, 1]) {
      box('cornice', k * 2.45, 1.4, 2.5, 0.22, 2.8, 0.22);
      const px = x + k * 2.45, pz = front + side * 2.5;
      this.addCollider(px - 0.12, pz - 0.12, px + 0.12, pz + 0.12, 'prop');
    }
    const path = LOT / 2 - 3 - 13 - depth / 2;
    this.bucket('concrete', groundPlane(x, front + side * path / 2, 2.4, path, Y + 0.025, 1, 3));
  }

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
    const water = new THREE.CylinderGeometry(4.0, 4.0, 0.06, 28); water.translate(cx, Y + 0.76, fz); B('water', water);
    const ped = new THREE.CylinderGeometry(0.55, 0.8, 2.4, 12); ped.translate(cx, Y + 1.5, fz); B('stStone', ped);
    const bowl = new THREE.CylinderGeometry(1.7, 0.6, 0.5, 20); bowl.translate(cx, Y + 2.9, fz); B('stStone', bowl);
    const w2 = new THREE.CylinderGeometry(1.5, 1.5, 0.05, 20); w2.translate(cx, Y + 3.23, fz); B('water', w2);
    // Струи из верхней чаши по баллистической дуге, без отдельных вызовов отрисовки.
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const at = (r, y) => new THREE.Vector3(cx + Math.cos(a) * r, Y + y, fz + Math.sin(a) * r);
      const arc = new THREE.QuadraticBezierCurve3(at(1.32, 3.21), at(2.28, 5.7), at(3.24, 0.76));
      B('water', new THREE.TubeGeometry(arc, 14, 0.035, 5));
    }
    this.addCollider(cx - 4.4, fz - 4.4, cx + 4.4, fz + 4.4, 'prop');
    // клумбы
    for (const [dx, dz] of [[-12, 4], [12, 4], [-12, 18], [12, 18]]) {
      B('stStone', boxGeo(cx + dx, Y + 0.3, cz + dz, 6, 0.6, 3));
      B('flowers', groundPlane(cx + dx, cz + dz, 5.4, 2.4, Y + 0.62, 2, 1));
      this.addCollider(cx + dx - 3, cz + dz - 1.5, cx + dx + 3, cz + dz + 1.5, 'prop');
    }
    for (const [dx, dz, ry] of [[0, 6, 0], [0, 16, Math.PI], [-7, 11, Math.PI / 2], [7, 11, -Math.PI / 2]]) this.bench(cx + dx, cz + dz, ry);
    for (const k of [-1, 1]) {
      for (const z of [3, 11, 19]) this.prop('palm', cx + k * 17, Y, cz + z, z + k, 1.4 + k * 0.1, 0.3);
    }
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
    // Отдельная стойка аренды: её хорошо видно с площади и легко найти по маркеру.
    B('stStone', boxGeo(cx + 22, Y + 0.78, cz + 14, 4.2, 1.55, 3.2));
    B('stGlass', boxGeo(cx + 22, Y + 1.55, cz + 12.38, 3.7, 0.85, 0.12));
    B('cornice', boxGeo(cx + 22, Y + 2.45, cz + 14, 4.8, 0.22, 3.8));
    this.sign('АРЕНДА СКУТЕРОВ', cx + 22, Y + 2.05, cz + 12.29, 0, 4.2, 0.72, '#8a6d1a');
    this.poi('rent', 'Аренда скутеров', cx + 22, cz + 18, '#ffd43b', '🛵');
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
    const models = ['sedan', 'hatch', 'hatch', 'suv', 'muscle', 'sedan', 'sport', 'rally', 'roadster', 'safari'];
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

  atm(x, z) {
    const a = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 0.8), new THREE.MeshStandardMaterial({ color: '#1a7a3a', emissive: '#0a3a1a' }));
    a.position.set(x, SIDEWALK_H + 1, z); this.props.add(a);
    this.addCollider(x - 0.5, z - 0.4, x + 0.5, z + 0.4, 'prop');
    this.poi('atm', 'Банкомат', x, z + 1.4, '#3ddc84', '$');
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
      // базовая конфигурация: поток +X, столб в углу (-c,+c), консоль в -Z
      for (let k = 0; k < 4; k++) {
        const th = (k * Math.PI) / 2;
        const ox = -c * Math.cos(th) + c * Math.sin(th), oz = c * Math.cos(th) + c * Math.sin(th);
        const x = X + ox, z = Z + oz;
        if (Math.abs(x) > HALF || Math.abs(z) > HALF) continue;
        this.tlights[k % 2].push([x, SIDEWALK_H, z, th, 1]);
        this.addCollider(x - 0.2, z - 0.2, x + 0.2, z + 0.2, 'prop');
      }
    }
  }

  buildTrees() {
    // деревья по краям тротуаров в жилых/средних районах
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const d = this.district(i, j);
      const cx = blockCenter(i), cz = blockCenter(j);
      if (i === 7 + BORDER && j === 10 + BORDER) continue;
      if (d === 'midrise' || (d === 'residential' && (j - BORDER) % 3 === 0)) {
        for (const side of [-1, 1]) for (const k of [-1, 1]) {
          this.prop('palm', cx + k * 8, SIDEWALK_H, cz + side * 28.5, i + k, 1.25 + side * k * 0.18, 0.3);
        }
      } else if (d === 'residential') {
        for (let k = -1; k <= 1; k++) this.trees.push([cx + k * 12 - 4, cz + LOT / 2 - 1.5]);
      } else if (d === 'downtown') {
        for (const k of [-1, 1]) this.prop('palm', cx + k * 10, SIDEWALK_H, cz + LOT / 2 - 1.5, rand(0, 6), rand(0.9, 1.1), 0.3);
      }
    }
    for (const [x, z] of this.trees) this.prop(pick(['tree1', 'tree2', 'tree3']), x, this.groundY(x, z), z, rand(0, 6), rand(0.8, 1.25), 0.35);
    // лес за городом (без коллизий)
    const forest = this.trees.length;
    for (let i = 0; i < 420; i++) {
      const a = Math.random() * Math.PI * 2, r = HALF / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a))) + rand(25, 260);
      this.prop(pick(['tree1', 'tree2', 'tree3', 'tree1']), Math.cos(a) * r, 0, Math.sin(a) * r, rand(0, 6), rand(0.9, 1.6));
    }
    this.forestCount = forest;
  }

  // Создание InstancedMesh для всех пропов
  buildProps() {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), p = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
    const shadowProps = /tree|palm|streetlight|trafficlight|busstop|fuelpump|watertank/;
    const make = (name, list, matOverride) => {
      const parts = propParts(name);
      if (name === 'palm') {
        const index = parts.findIndex(p => p.material.name === 'Leaves2');
        if (index >= 0) parts[index] = palmCrown();
      }
      // разбивка по чанкам 6x6: работает отсечение по камере и по дальности
      const CN = 8, CH = (2 * HALF + 520) / CN, groups = new Map();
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
    // светофоры: две группы с противоположными фазами
    this.tlMats = [{}, {}];
    this.tlights.forEach((list, gi) => make('trafficlight', list, (mt) => {
      const n = mt.name;
      if (!/^TL_/.test(n)) return null;
      if (!this.tlMats[gi][n]) { this.tlMats[gi][n] = mt.clone(); this.tlMats[gi][n].emissive.set(n === 'TL_Red' ? '#ff2010' : n === 'TL_Yellow' ? '#ffb000' : '#20ff60'); }
      return this.tlMats[gi][n];
    }));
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
    this.tlT = (this.tlT || 0) + dt;
    for (const rotor of this.rotors) if (rotor.visible) rotor.rotation.z -= 0.78 * dt;
    if (this.clock && G.time != null) this.clock.draw(G.time);
    const cyc = this.tlT % 24;
    // фаза A: зелёный 0-10, жёлтый 10-12, красный 12-24; B наоборот
    const st = (t) => (t < 10 ? 'TL_Green' : t < 12 ? 'TL_Yellow' : 'TL_Red');
    const phase = [st(cyc), st((cyc + 12) % 24)];
    this.tlMats.forEach((mats, gi) => {
      for (const [n, mt] of Object.entries(mats)) mt.emissiveIntensity = n === phase[gi] ? 3 : 0.05;
    });
    for (const f of this.fires || []) f.intensity = (3 + this.night * 14) * (0.8 + Math.random() * 0.35);
    for (const m of this.lampMats || []) if (/Fire/.test(m.name)) m.emissiveIntensity = 2.5 + Math.random();
    // дальние чанки города не рисуем (за туманом)
    this.chT = (this.chT || 0) - dt;
    if (this.chT < 0 && this.chunks) {
      this.chT = 0.5;
      const far = (this.drawDistance || 600) + 40;
      for (const m of this.chunks) {
        const bs = m.isInstancedMesh ? m.boundingSphere : m.geometry.boundingSphere;
        m.visible = Math.hypot(bs.center.x - px, bs.center.z - pz) - bs.radius < far;
      }
      // отдельные объекты города (машины-декорации, вывески, двери)
      for (const o of this.props.children) o.visible = Math.hypot(o.position.x - px, o.position.z - pz) < far;
    }
    // дальние припаркованные машины не рисуем
    this.parkT = (this.parkT || 0) - dt;
    if (this.parkT < 0 && this.parked) {
      this.parkT = 0.7;
      for (const v of this.parked) v.group.visible = !!v.driver || v.kind !== 'parked' || (v.x - px) ** 2 + (v.z - pz) ** 2 < 200 * 200;
    }
    if (!this.pointLights.length) return;
    if (this.night < 0.3) { for (const l of this.pointLights) l.intensity = 0; return; }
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
      const r = HALF / Math.max(Math.abs(Math.sin(a)), Math.abs(Math.cos(a))) + rand(330, 520);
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
      parts.push(g.toNonIndexed ? g : g);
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
      ...AREAS.map(a => [a.name.toUpperCase(), blockCenter(a.i), blockCenter(a.j) - (a.id === 'wind' ? 68 : 100)]),
      ['ДАУНТАУН', 0, 0], ['ВЕКСОР-ХИЛЛЗ', 468, 468], ['ПРОМЗОНА', -468, 450], ['ПРОМЗОНА', 470, -470],
      ['СТАРЫЙ ГОРОД', -420, -420], ['СПАЛЬНЫЙ РАЙОН', -440, 60], ['ЗАРЕЧЬЕ', 440, 40], ['СЕВЕРНЫЙ КВАРТАЛ', 0, -470], ['ЮЖНЫЙ КВАРТАЛ', -60, 470],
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
    this.night = k;
    for (const m of this.nightMats) m.emissiveIntensity = k * 1.4;
    this.mats.neon.emissiveIntensity = 0.45 + k * 3;
    this.mats.retro.emissiveIntensity = 0.28 + k * 1.8;
    for (const m of this.lampMats || []) if (!/Fire/.test(m.name)) m.emissiveIntensity = 0.2 + k * 8;
    // ориентир без тумана: ночью холм темнеет, буквы — в подсветке прожекторов
    if (this.landmark) {
      this.landmark.hillM.color.setScalar(1 - k * 0.8);
      for (const m of this.landmark.letterM) m.color.setScalar(1 - k * 0.25);
    }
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
