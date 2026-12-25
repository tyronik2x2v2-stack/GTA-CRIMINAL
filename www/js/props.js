// Предметы улицы на карте GTA San Andreas: банкоматы и светофоры. Встроенный город берёт их из props.glb (assets.js, world.js);
// здесь они собираются из коробок: банкомат — отдельная модель с горящей вывеской, светофор — столб с консолью и фонарями,
// которые загораются по сигналу (traffic.js). Каждый предмет виден только вблизи игрока, поэтому кадры не тяжелеют.
import * as THREE from '../lib/three.module.min.js';
import { clamp, G } from './state.js';
import { weather } from './gtasky.js';

const paint = (color, rough = 0.6, metal = 0.1, emissive = '#000000', intensity = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive, emissiveIntensity: intensity });
const steel = paint('#9aa1a8', 0.35, 0.9), dark = paint('#1d1f22', 0.6, 0.1), pole = paint('#3b4046', 0.45, 0.8), concrete = paint('#8d887e', 0.95, 0), rubber = paint('#0c0c0e', 0.8, 0);
const greenGlow = paint('#12b866', 0.4, 0, '#0f7a45', 1.6), screenGlow = paint('#5fb6f2', 0.25, 0, '#2f8fd0', 1.1), slotGlow = paint('#111318', 0.5, 0, '#ffd166', 0.5);

function tex(draw, w = 256, h = 128) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
let signTex = null, faceTex = null;

// Днём модели освещены общим светом сцены, а ночью и в непогоду на карте GTA SA (там нет уличных фонарей) они темнеют
// вместе с ней и подкрашиваются цветом тумана: горит у них только то, что должно светиться само (вывеска, фонари)
const tmp = new THREE.Color(), black = new THREE.Color('#000000');
export function fogLit(mat) {
  if (!mat || !mat.userData || !mat.userData.c) return mat; // у этого цвета нет своего «дневного» цвета — подкрашивать нечего
  if (mat.userData.night === undefined) mat.userData.night = mat.emissiveIntensity || 0;
  const f = G.scene?.fog;
  let lum = 0.22, fx = 0.3;
  if (f) { f.color.getRGB(tmp, THREE.SRGBColorSpace); lum = tmp.r * 0.3 + tmp.g * 0.55 + tmp.b * 0.15; fx = clamp((lum - 0.03) * 1.6, 0.3, 1.15); }
  const day = G.world?.gta ? fx : 1;
  mat.color.copy(mat.userData.c).multiplyScalar(day).lerp(f ? f.color : black, (1 - day) * 0.22);
  mat.emissiveIntensity = mat.userData.night * (1.25 - Math.min(1, lum * 1.4) * 0.55 + (weather.dark || 0) * 0.3);
  return mat;
}

const box = (w, h, d, mat, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); return m; };

// Банкомат. Лицом смотрит в +Z. Высота 1,72 м, ширина 0,78 м
export function atmModel() {
  signTex ||= tex((g, w, h) => {
    g.fillStyle = '#0d8f4c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; g.font = '900 52px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText('БАНКОМАТ', w / 2, h / 2 + 2);
  }, 256, 64);
  faceTex ||= tex((g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#9bd6ff'); gr.addColorStop(1, '#4a9ad8'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#0d2a4a'; g.font = '800 17px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('ВСТАВЬТЕ', w / 2, h * 0.42); g.fillText('КАРТУ', w / 2, h * 0.62);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.fillRect(0, 0, w, 5);
  }, 128, 96);
  const g = new THREE.Group();
  g.add(box(0.86, 0.12, 0.7, concrete, 0, 0.06, 0));
  g.add(box(0.78, 1.6, 0.6, steel, 0, 0.92, 0));
  g.add(box(0.8, 0.06, 0.62, dark, 0, 1.75, 0));
  g.add(box(0.7, 0.34, 0.12, greenGlow, 0, 1.5, 0.31));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.17), new THREE.MeshBasicMaterial({ map: signTex })); sign.position.set(0, 1.52, 0.375); g.add(sign);
  const hood = box(0.74, 0.05, 0.26, dark, 0, 1.33, 0.4); hood.rotation.x = 0.12; g.add(hood);
  g.add(box(0.5, 0.38, 0.03, dark, 0, 1.08, 0.3));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.33), new THREE.MeshBasicMaterial({ map: faceTex })); face.position.set(0, 1.08, 0.318); g.add(face);
  const keys = box(0.46, 0.05, 0.22, dark, 0, 0.8, 0.42); keys.rotation.x = 0.42; g.add(keys);
  for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) { const k = box(0.07, 0.02, 0.045, c === 2 && r === 3 ? paint('#c0392b') : c === 0 && r === 3 ? paint('#1f9d55') : steel, (c - 1) * 0.1, 0.812 + 0.012, 0.46 - r * 0.052); k.rotation.x = 0.42; g.add(k); }
  g.add(box(0.3, 0.045, 0.04, slotGlow, 0.16, 0.98, 0.315));
  g.add(box(0.42, 0.07, 0.05, rubber, 0, 0.56, 0.31));
  g.add(box(0.6, 0.5, 0.02, paint('#7d848b', 0.4, 0.8), 0, 0.3, 0.3));
  for (const m of g.children) { m.castShadow = true; m.receiveShadow = true; if (!own.has(m.material)) { own.add(m.material); m.material.userData.c = m.material.color.clone(); } }
  g.userData.height = 1.78;
  return g;
}
const own = new Set();
// материалы всех поставленных банкоматов: их подкрашивает fogLit раз в кадр
export const litMaterials = (root, out) => root.traverse((o) => { if (o.isMesh && own.has(o.material)) out.add(o.material); return false; });

// Столб светофора с консолью. Стоит в углу перекрёстка (местная точка (−0, 0)); консоль идёт по +Z до стороны дороги,
// фонари смотрят по +X — навстречу тем, кто едет в −X. top — высота над землёй (в SA перекрёстки бывают разной ширины).
// materials — три материала (красный, жёлтый, зелёный): свои у каждой группы направления, общие на все столбы группы.
export function lightModel(materials, { arm = 3.2, height = 5.4, scale = 1 } = {}) {
  const g = new THREE.Group(), H = height * scale;
  g.add(box(0.34 * scale, 0.25 * scale, 0.34 * scale, concrete, 0, 0.12 * scale, 0));
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * scale, 0.13 * scale, H, 8), pole); post.position.set(0, H / 2, 0); g.add(post);
  const length = (arm + 0.5) * scale;
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07 * scale, 0.07 * scale, length, 6), pole); bar.rotation.x = Math.PI / 2; bar.position.set(0, H - 0.25 * scale, length / 2 - 0.2 * scale); g.add(bar);
  // материалы дают по-разному: встроенный город — списком, карта GTA SA — набором { red, yellow, green, set }
  const [red, yellow, green] = Array.isArray(materials) ? materials : [materials.red, materials.yellow, materials.green], lens = [red, yellow, green];
  const head = (z, y) => {
    g.add(box(0.22 * scale, 1.08 * scale, 0.42 * scale, rubber, 0.02 * scale, y, z));
    for (let k = 0; k < 3; k++) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.135 * scale, 0.135 * scale, 0.06 * scale, 12), lens[k]);
      l.rotation.z = Math.PI / 2; l.position.set(0.15 * scale, y + (0.33 - k * 0.33) * scale, z); g.add(l);
      g.add(box(0.16 * scale, 0.03 * scale, 0.34 * scale, rubber, 0.2 * scale, y + (0.48 - k * 0.33) * scale, z));
    }
  };
  head((arm - 0.2) * scale, H - 0.86 * scale);
  head((arm - 2.0) * scale, H - 0.86 * scale);
  head(0.02 * scale, H - 2.55 * scale); // дублёр на столбе: виден тем, кто стоит у самой стоп-линии
  const plate = box(0.2 * scale, 0.26 * scale, 0.26 * scale, dark, 0.1 * scale, H - 1.8 * scale, 0); g.add(plate);
  for (const m of g.children) m.receiveShadow = true;
  return g;
}

// материалы трёх фонарей одной группы направления: state — 'red' | 'yellow' | 'green'
export function lampMaterials() {
  const m = {
    red: paint('#3a0a08', 0.35, 0, '#ff2a1a', 0.02),
    yellow: paint('#3a2a05', 0.35, 0, '#ffb400', 0.02),
    green: paint('#06301a', 0.35, 0, '#1dff6a', 0.02),
  };
  m.set = (state) => {
    for (const k of ['red', 'yellow', 'green']) {
      const on = k === state;
      m[k].color.set(k === 'red' ? (on ? '#ff4a3a' : '#3a0a08') : k === 'yellow' ? (on ? '#ffc23a' : '#3a2a05') : (on ? '#3dff8a' : '#06301a'));
      m[k].emissiveIntensity = on ? 3.2 : 0.02;
    }
  };
  m.set('red');
  return m;
}

// ---------- банкоматы на карте GTA San Andreas ----------
// Точки «Банкомат» на карте — это только места для действия, самого аппарата там не нарисовано. Здесь к каждой такой точке
// (и к каждому банку) ставится модель. Ячейки карты загружаются по мере приближения, поэтому аппарат ищет своё место
// на земле, когда она под ним появилась: сдвигается туда, где можно стоять, и поворачивается лицом к проходу.
const ATM_R = 120;
export class Atms {
  constructor(world) { this.w = world; this.list = []; this.mats = new Set(); this.t = 9; this.night = 0; }

  build() {
    const pts = this.w.pois.filter((q) => q.type === 'atm' || q.type === 'bank');
    // второй банкомат у банка с другой стороны входа — чтобы в банке всегда был рабочий аппарат под рукой
    for (const b of pts.filter((q) => q.type === 'bank')) if (!pts.some((q) => q.type === 'atm' && Math.hypot(q.x - b.x, q.z - b.z) < 12)) {
      const side = this.spotNear(b, 3.5) || this.spotNear(b, 5);
      if (side) pts.push({ type: 'atm', name: 'Банкомат у банка', x: side.x, y: side.y, z: side.z, color: '#3ddc84', icon: '$' });
    }
    // карту (дороги и коллизии) мир догружает не сразу: дополнительные банкоматы ставятся, когда она готова (update)
    this.addModels(pts); this.moreDone = false;
    this.n = this.list.length;
  }

  // модели аппаратов к точкам «Банкомат» и «Банк»
  addModels(pts) {
    for (const q of pts) {
      if (this.list.some((a) => a.q === q)) continue;
      const m = atmModel();
      m.visible = false; m.position.set(q.x, q.y ?? 0, q.z);
      this.w.props.add(m); litMaterials(m, this.mats);
      this.list.push({ q, m, placed: false, tries: 0 });
    }
    this.n = this.list.length;
  }

  // больше банкоматов, чем отмечено на карте: у магазинов 24/7, заправок, вокзалов, полиции, больниц и автосалонов (если ближе 28 м
  // банкомата уже нет) и на тротуаре у дорог городов — чтобы от штрафа или до банка всегда было недалеко. Место каждого
  // аппарат ищет сам, когда вокруг загрузится земля (place); подходящего места не нашлось — точки просто нет, как и было
  more(pts) {
    const W = this.w, P = W.paths, made = this.made = this.made || [];
    if (!P?.n || !W.col) return made;
    const NAME = { shop: 'Магазин 24/7', gas: 'АЗС', station: 'Вокзал', police: 'Полиция', hospital: 'Больница', dealer: 'Автосалон', casino: 'Казино', cityhall: 'Мэрия' };
    const near = (x, z, R) => pts.some((q) => Math.hypot(q.x - x, q.z - z) < R);
    const add = (x, y, z, name) => { const q = { type: 'atm', name, x, y, z, color: '#3ddc84', icon: '$' }; pts.push(q); made.push(q); W.pois.push(q); W.addHint?.(q); return q; };
    let n = 0;
    for (const q of [...W.pois]) {
      if (!NAME[q.type] || q.y == null || near(q.x, q.z, 28)) continue;
      // раньше аппарат ставился «на глаз» — в четырёх с половиной метрах от точки, и нередко попадал на проезжую часть.
      // теперь место проверяется: земля есть, стены нет, дороги нет. Не нашлось — банкомата здесь не будет.
      const s = this.drySpot(q.x, q.y, q.z);
      if (!s) continue;
      add(s.x, s.y, s.z, 'Банкомат · ' + (q.name?.includes('·') ? q.name : NAME[q.type])); n++;
    }
    // в городах — у дороги; от точки появления в Лос-Сантосе и в Сан-Фиерро — в шаговой доступности
    const towns = [[1743, 1858, 12.4], [2490, 1668, 12.3], [-1973, -118, 26.7], [2030, -1000, 9.8]];
    let town = 0;
    for (const [x0, z0, y0] of towns) {
      let k = 0;
      for (let r = 16; r <= 150 && k < 4; r += 14) {
        const a0 = Math.round((r * 1.7) % 16) / 16 * Math.PI * 2;
        for (let a = a0; a < a0 + Math.PI * 2 - 0.01 && k < 4; a += Math.PI / 8) {
          const x = x0 + Math.cos(a) * r, z = z0 + Math.sin(a) * r;
          if (near(x, z, 70)) continue;
          const rd = P.road(x, z, y0, 40);
          if (!rd || rd.d > 40) continue;
          // на обочине, в стороне от проезжей части
          let ux = (x - rd.x) / (rd.d || 1), uz = (z - rd.z) / (rd.d || 1);
          if (rd.d < 1) { ux = 0; uz = 0; }
          const off = rd.half + 1.8, sx = rd.x + ux * off, sz = rd.z + uz * off;
          if (near(sx, sz, 45) || P.road(sx, sz, y0, 40)?.d < (P.road(sx, sz, y0, 40)?.half || 0) + 1.2) continue;
          const y = W.resolveY?.(sx, sz, rd.y) ?? rd.y;
          if (y == null || Math.abs(y - rd.y) > 1.2) continue;
          if (W.isOnRoad?.(sx, sz)) continue; // на проезжей части банкоматов не бывает
          if (W.col?.collide(sx, sz, 0.7, y, 0.7, 1.8).hit) continue; // и в стене тоже
          add(sx, y, sz, 'Банкомат'); k++; town++;
        }
      }
    }
    this.added = (this.added || 0) + n + town;
    return made;
  }

  // место для банкомата рядом с точкой: земля есть, стены нет, проезжей части нет. → { x, y, z } или null
  drySpot(x, y, z) {
    const c = this.w.col, W = this.w, y0 = y ?? 0;
    if (!c?.floor) return { x: x + 4.5, y: y0, z: z + 3 }; // родной город: тротуары широкие, ставим как раньше
    for (let r = 2.5; r <= 9; r += 1.3) {
      for (let k = 0; k < 12; k++) {
        const a = k * Math.PI / 6, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        const f = c.floor(px, pz, y0 + 2.4);
        if (f == null || Math.abs(f - y0) > 2.2) continue;
        if (c.collide(px, pz, 0.75, f, 0.75, 1.9).hit) continue;
        if (W.isOnRoad?.(px, pz)) continue; // не на дороге
        return { x: px, y: f, z: pz };
      }
    }
    return null;
  }

  // свободное место для человека в R метрах от точки: → { x, y, z }
  spotNear(q, R) {
    const c = this.w.col, y0 = q.y ?? 0;
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4, x = q.x + Math.cos(a) * R, z = q.z + Math.sin(a) * R, f = c.floor(x, z, y0 + 2.2);
      if (f != null && Math.abs(f - y0) < 1.4 && !c.collide(x, z, 0.45, f, 0.62, 1.6).hit) return { x, y: f, z };
    }
    return null;
  }

  // поставить аппарат там, где земля уже загружена
  place(a) {
    const c = this.w.col, q = a.q, y0 = q.y ?? 0;
    if (!this.w.loaded(q.x, q.z)) return false;
    let best = null;
    // ищем ближайшее к точке место, где аппарат стоит на земле и не упирается в стену; лицом — туда, где свободно
    for (let r = 0; r <= 6 && !best; r += 0.75) for (let k = 0; k < (r ? 12 : 1) && !best; k++) {
      const ang = k * Math.PI / 4, x = q.x + Math.cos(ang) * r, z = q.z + Math.sin(ang) * r, f = c.floor(x, z, y0 + 2.2);
      if (f == null || Math.abs(f - y0) > 1.6 || c.collide(x, z, 0.62, f, 0.62, 1.7).hit) continue;
      if (this.w.isOnRoad?.(x, z)) continue; // на проезжей части банкоматов не бывает
      for (let j = 0; j < 8 && !best; j++) {
        const face = j * Math.PI / 4, fx = Math.sin(face), fz = Math.cos(face);
        if (c.collide(x + fx * 0.95, z + fz * 0.95, 0.42, f, 0.62, 1.6).hit) continue;
        const ff = c.floor(x + fx * 1.0, z + fz * 1.0, f + 0.8);
        if (ff == null || Math.abs(ff - f) > 0.6) continue;
        best = { x, y: f, z, face };
      }
    }
    a.tries++;
    if (!best) {
      if (a.tries < 6) return false; // ищем дольше: земля вокруг может ещё догружаться
      // подходящего места так и не нашлось — убираем аппарат совсем, чтобы он не остался посреди дороги
      this.drop(a);
      return false;
    }
    a.m.position.set(best.x, best.y - 0.02, best.z); a.m.rotation.y = best.face;
    // ящик коллизии поперёк лица аппарата
    const wx = Math.abs(Math.cos(best.face)) * 0.44 + Math.abs(Math.sin(best.face)) * 0.36, wz = Math.abs(Math.sin(best.face)) * 0.44 + Math.abs(Math.cos(best.face)) * 0.36;
    a.col = { minX: best.x - wx, maxX: best.x + wx, minZ: best.z - wz, maxZ: best.z + wz, y0: best.y - 1, y1: best.y + 1.75 };
    c.extra.push(a.col);
    // точка действия — перед аппаратом, там, где игрок стоит лицом к экрану
    a.q.x = best.x + Math.sin(best.face) * 1.05; a.q.z = best.z + Math.cos(best.face) * 1.05; a.q.y = best.y; a.q.yaw = best.face;
    a.placed = true; a.done = true;
    G.gp?.syncPoint?.(a.q); // точка действия переехала вместе с аппаратом — она теперь перед ним
    return true;
  }

  // убрать банкомат, для которого не нашлось места на земле: модель прячется, точка действия и метка удаляются
  drop(a) {
    a.done = true; a.placed = false;
    if (a.m) { a.m.visible = false; this.w.props.remove(a.m); a.m = null; }
    const gp = G.gp;
    if (gp && a.q) {
      const i = gp.points.indexOf(a.q); if (i >= 0) gp.points.splice(i, 1);
      for (const m of [...(gp.markers || [])]) if (m.position && Math.hypot(m.position.x - a.q.x, m.position.z - a.q.z) < 2) { gp.markers.splice(gp.markers.indexOf(m), 1); m.parent?.remove(m); }
    }
    const j = this.list.indexOf(a); if (j >= 0) this.list.splice(j, 1);
    const k = this.w.pois.indexOf(a.q); if (k >= 0) this.w.pois.splice(k, 1);
  }

  update(px, pz, dt) {
    this.t += dt;
    // карта догрузилась — ставим дополнительные банкоматы (у магазинов, заправок, вокзалов, полиции, в городах) и отдаём их игре
    // как точки действия: у каждого можно снять деньги и оплатить штраф
    if (!this.moreDone && this.w.paths?.n && this.w.col) {
      this.moreDone = true;
      const pts = this.more(this.list.map((a) => a.q));
      this.addModels(pts);
      for (const q of pts) { q.later = true; G.gp?.addPoiPoint?.(q); }
    }
    if (this.t >= 0.5) {
      this.t = 0;
      for (const a of [...this.list]) { // копия списка: банкомат без места удаляется прямо в цикле
        if (!a.m) continue;
        const d = Math.hypot(a.m.position.x - px, a.m.position.z - pz);
        if (d > ATM_R + 30) { a.m.visible = false; continue; }
        if (!a.done) this.place(a);
        a.m.visible = a.placed && d < ATM_R;
      }
    }
    this.nightT = (this.nightT || 0) + dt;
    if (this.nightT >= 0.3) { this.nightT = 0; for (const m of this.mats) fogLit(m); }
  }
}
