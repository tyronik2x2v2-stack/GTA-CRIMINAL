// Разрушаемые предметы улицы по правилам GTA San Andreas: фонари, светофоры, заборы, скамейки, гидранты, ящики.
// Свойства — из object.dat, места — номера вершин в готовых ячейках карты (assets/breakables.json, tools/gtasa/build-breakables.mjs).
// Удар сильнее предела срыва (uproot) валит предмет целиком, удар сильнее 150 / множитель разбивает его на куски.
// Предмет хранит каждый игрок у себя, как в SA-MP: чужие машины сбивают его и на вашем экране. Вдали от игрока он встаёт на место.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, rand, randi } from './state.js';
import { FX } from './fx.js';
import { Body, addBody, dropBodies, boxPoints, STEP } from './rigid.js';

const U = 50, SMASH = 150, MIN_HIT = 20, HEALTH = 1000, SOLID = 9999, HEAVY = 99998;
const BACK = 130;                 // дальше этого, м, предмет возвращается на место
const FAR = 1e6;                  // сюда уносим вершины коллизии сбитого предмета
const ALL = 0xffff;
const LAMP = 1, FENCE = 4;        // особые случаи object.dat: столб; забор и лёгкая мебель двора
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), A = new THREE.Vector3(), B = new THREE.Vector3(), ONE = new THREE.Vector3(1, 1, 1);

export class Breakables {
  static async load(report) {
    try {
      const r = await fetch('./assets/breakables.json'); if (!r.ok) return null; const d = await r.json();
      if (d.v !== 1 || d.pack[0] !== report?.vertices || d.pack[1] !== report?.triangles) { console.warn('[GTA SA] список разрушаемых предметов от другой карты'); return null; }
      return new Breakables(d);
    } catch (e) { console.warn('[GTA SA] разрушаемые предметы', e); return null; }
  }
  constructor(d) {
    this.models = d.models; this.cells = new Map(); this.byCol = new Map(); this.out = new Set(); this.breaking = []; this.t = 0;
    for (const [k, l] of Object.entries(d.cells)) {
      const list = l.map((o) => ({ m: d.models[o[0]], x: o[1], y: o[2], z: o[3], q: o.slice(4, 8), runs: o[8], col: o[9], cell: k, hp: HEALTH, gone: false, parts: null, saved: null }));
      this.cells.set(k, list);
      for (const o of list) for (let i = 0; i < o.col.length; i += 3) { const c = o.col[i]; let a = this.byCol.get(c); if (!a) this.byCol.set(c, a = []); a.push({ o, first: o.col[i + 1], n: o.col[i + 2] }); }
    }
  }
  attach(map) { this.map = map; this.col = map.col; this.col.onCell = (k, C) => this.colLoaded(k, C); }

  // ---------- картинка ----------
  // Ячейка читается: запоминаем вершины и треугольники каждого предмета — потом копии в памяти не будет
  grab(c, h, buf, base) {
    const list = c.n === 'hd' && this.cells.get(c.k); if (!list) return;
    const per = h.g.map(() => []);
    for (const o of list) { o.parts = []; for (let i = 0; i < o.runs.length; i += 3) per[o.runs[i]]?.push([o.runs[i + 1], o.runs[i + 2], o]); }
    per.forEach((runs, gi) => {
      if (!runs.length) return; const g = h.g[gi], V = new Uint16Array(buf, base + g.v, g.n * 8), I = g.w === 4 ? new Uint32Array(buf, base + g.i, g.all) : new Uint16Array(buf, base + g.i, g.all);
      const own = new Uint16Array(g.n).fill(ALL), parts = runs.map(([first, n, o]) => { const p = { gi, first, n, V: V.slice(first * 8, (first + n) * 8), idx: [], cls: g.c, kind: g.k, o: h.o, s: h.s }; o.parts.push(p); return p; });
      runs.forEach(([first, n], i) => own.fill(i, first, first + n));
      for (let i = 0; i < I.length; i += 3) { const r = own[I[i]]; if (r === ALL || own[I[i + 1]] !== r || own[I[i + 2]] !== r) continue; const p = parts[r]; p.idx.push(I[i] - p.first, I[i + 1] - p.first, I[i + 2] - p.first); }
    });
    for (const o of list) if (o.gone) for (const p of o.parts) new Uint16Array(buf, base + h.g[p.gi].v, h.g[p.gi].n * 8).fill(0, p.first * 8, (p.first + p.n) * 8);
  }
  dropCell(c) {
    const list = c.n === 'hd' && this.cells.get(c.k); if (!list) return;
    dropBodies((b) => b.item?.cell === c.k);
    this.breaking = this.breaking.filter((q) => { if (q.o.cell !== c.k) return true; this.endBreak(q); return false; });
    for (const o of list) { if (o.gone) this.restore(o); o.parts = null; }
  }
  // показать или спрятать предмет в уже загруженной ячейке: его вершины схлопываются в точку прямо в видеопамяти
  paint(o, on) {
    const c = this.map.hdOf.get(o.cell); if (c?.st !== 2 || !o.parts) return;
    const gl = this.map.gl;
    for (const p of o.parts) {
      const M = c.meshes[p.gi], ib = M.geometry.attributes.position.data;
      if (ib.array) { ib.array.set(on ? p.V : new Uint16Array(p.V.length), p.first * 8); continue; } // ещё не в видеопамяти
      if (!M.userData.glb) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, M.userData.glb); gl.bufferSubData(gl.ARRAY_BUFFER, p.first * 16, on ? p.V : new Uint16Array(p.V.length));
    }
  }

  // ---------- коллизия ----------
  colLoaded(k, C) {
    const l = this.byCol.get(k); if (!l) return;
    const own = new Uint16Array(C.v.length / 3).fill(ALL); l.forEach((e, i) => own.fill(i, e.first, e.first + e.n));
    C.items = l.map((e) => e.o); C.own = new Uint16Array(C.m.length); for (let i = 0; i < C.own.length; i++) C.own[i] = own[C.t[i * 3]];
    for (const e of l) if (e.o.gone) this.shift(C, e, false);
  }
  shift(C, e, on) {
    if (on) { if (e.keep) C.v.set(e.keep, e.first * 3); e.keep = null; return; }
    e.keep = C.v.slice(e.first * 3, (e.first + e.n) * 3); for (let i = 0; i < e.n; i++) C.v[(e.first + i) * 3] += FAR;
  }
  solid(o, on) { for (let i = 0; i < o.col.length; i += 3) { const k = o.col[i], C = this.col.cells.get(k), e = this.byCol.get(k).find((q) => q.o === o && q.first === o.col[i + 1]); if (C) this.shift(C, e, on); else e.keep = null; } }

  take(o) { if (o.gone) return; o.gone = true; this.out.add(o); this.paint(o, false); this.solid(o, false); }
  restore(o) { if (!o.gone) return; o.gone = false; o.hp = HEALTH; o.wet = false; this.out.delete(o); this.paint(o, true); this.solid(o, true); }

  // ---------- предмет как отдельная модель ----------
  matrix(o) { return M4.compose(A.set(o.x, o.y, o.z), Q.set(...o.q), ONE); }
  // piece: один материал — один кусок, faces: каждый треугольник отдельно
  meshes(o, fade, faces = false) {
    const inv = this.matrix(o).clone().invert(), out = [], mats = new Map();
    const mat = (p) => { const k = p.cls + '_' + p.kind; if (!mats.has(k)) mats.set(k, fade ? this.map.newMat(p.cls, 2, { uFade: fade }) : this.map.mat(p.cls, p.kind)); return mats.get(k); };
    for (const p of o.parts || []) {
      if (!p.idx.length) continue;
      const n = p.n, pos = new Float32Array(n * 3), aL = new Float32Array(n), aU = new Float32Array(n * 2), aC = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) { const v = i * 8; A.set(p.V[v] * p.s + p.o[0], p.V[v + 1] * p.s + p.o[1], p.V[v + 2] * p.s + p.o[2]).applyMatrix4(inv).toArray(pos, i * 3); aL[i] = p.V[v + 3]; aU[i * 2] = p.V[v + 4]; aU[i * 2 + 1] = p.V[v + 5]; aC[i * 2] = p.V[v + 6]; aC[i * 2 + 1] = p.V[v + 7]; }
      const sets = new Map(); // куски: по текстуре или по треугольнику
      for (let t = 0; t < p.idx.length; t += 3) { const k = faces ? Math.floor(t / 3 / Math.ceil(p.idx.length / 3 / 24)) : p.V[p.idx[t] * 8 + 3] & 0xfff; let l = sets.get(k); if (!l) sets.set(k, l = []); l.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]); }
      for (const idx of fade ? sets.values() : [p.idx]) {
        const g = new THREE.BufferGeometry(), N = idx.length, P = new Float32Array(N * 3), L = new Float32Array(N), T = new Float32Array(N * 2), C = new Float32Array(N * 2), c = new THREE.Vector3();
        idx.forEach((s, i) => { for (let q = 0; q < 3; q++) P[i * 3 + q] = pos[s * 3 + q]; L[i] = aL[s]; T[i * 2] = aU[s * 2]; T[i * 2 + 1] = aU[s * 2 + 1]; C[i * 2] = aC[s * 2]; C[i * 2 + 1] = aC[s * 2 + 1]; });
        if (fade) { for (let i = 0; i < N; i++) c.add(A.fromArray(P, i * 3)); c.divideScalar(N); for (let i = 0; i < N; i++) A.fromArray(P, i * 3).sub(c).toArray(P, i * 3); }
        g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aL', new THREE.BufferAttribute(L, 1)); g.setAttribute('aU', new THREE.BufferAttribute(T, 2)); g.setAttribute('aC', new THREE.BufferAttribute(C, 2));
        const m = new THREE.Mesh(g, mat(p)); m.receiveShadow = true; m.userData.at = c; out.push(m);
      }
    }
    return { out, mats: fade ? [...mats.values()] : [] };
  }

  // ---------- удар ----------
  // ObjectDamage: → true, если предмет исчез. I — сила удара, dir — куда бьют
  damage(o, I, at = null, dir = null) {
    const m = o.m; if (o.gone) return false;
    o.hp = Math.max(0, o.hp - I * m.mul); if (!m.eff) return false;
    let dead = false;
    if (I * m.mul > SMASH || o.hp === 0) {
      if (m.eff >= 200) { this.smash(o, I * m.mul > (m.sm || 100) * SMASH); dead = true; }
      else if (m.eff === 20) { this.take(o); dead = true; }
      else if (m.eff === 21) { if (o.broken) { this.take(o); dead = true; } o.broken = true; }
    }
    const p = this.center(o);
    if (dead) {
      if (m.boom) { FX.explosion(p.x, p.y, p.z, {}); return true; }
      this.sound(o, 1);
    }
    if (m.fx && (dead && m.fx !== 1 || !dead && m.fx !== 2 && I > 30 || !dead && m.fx === 2 && m.eff === 1 && I > 30)) this.effect(o, m.off ? p : at || p, dir);
    return dead;
  }
  center(o) { const b = o.m.box; return new THREE.Vector3((b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2).applyMatrix4(this.matrix(o)); }
  kindOf(o) { const n = o.m.n; return /wood|crate|palette|bench|table|panel|porch|newstand|outhouse|garrage|cart|ladder/.test(n) ? 'wood' : /box|card|bag|towel|chair|canopy|paper/.test(n) ? 'soft' : /tree|palm|veg_|cact|life/.test(n) ? 'plant' : 'metal'; }
  effect(o, p, dir) {
    if (!FX.near(p.x, p.z, 90)) return;
    const k = this.kindOf(o), dx = dir ? dir.x * 3 : 0, dz = dir ? dir.z * 3 : 0;
    if (k === 'plant') for (let i = 0; i < 3; i++) FX.chunks(p.x + rand(-1, 1), p.y + rand(0, 2), p.z + rand(-1, 1), 4, ['#3f5a24', '#55702f', '#6b5a32'][i], 2.5);
    else if (k === 'metal') { FX.sparks(p.x, p.y, p.z, 14, dx, dz, 4); FX.chunks(p.x, p.y, p.z, 4, '#77736b', 4); }
    else { FX.chunks(p.x, p.y, p.z, 9, k === 'wood' ? '#8a6a42' : '#b08d5c', 4); FX.smoke(p.x, p.y, p.z, { alpha: 0.25, size: 0.6, life: 1, tone: 0.3 }); }
  }
  sound(o, k) {
    const p = this.center(o); if (!FX.near(p.x, p.z, 70)) return;
    if (this.kindOf(o) === 'metal') G.sfx?.crash?.(clamp(0.35 * k, 0.1, 0.8), p); else G.sfx?.sound?.('thud', { gain: 0.6 * k, at: p });
  }

  // Предмет сорвало с места: дальше он летит и катится сам
  loose(o) {
    if (o.gone) return null;
    const m = o.m, b = m.box;
    let holder = null;
    if (FX.ready && o.parts?.length) {
      holder = new THREE.Group(); for (const M of this.meshes(o, null).out) holder.add(M);
      this.matrix(o).decompose(holder.position, holder.quaternion, holder.scale); FX.scene.add(holder);
    }
    this.take(o);
    if (/^fire_hydrant/.test(m.n) && !o.wet) { o.wet = true; FX.jet({ x: o.x, y: o.y + b[1] + 0.2, z: o.z, life: 45, water: true }); }
    if (!holder) return null;
    const min = new THREE.Vector3(b[0], b[1], b[2]), max = new THREE.Vector3(b[3], b[4], b[5]), com = new THREE.Vector3(0, 0, 0);
    if (m.sp === LAMP) com.y = b[1] + (b[4] - b[1]) * 0.2; // у столба тяжёлый низ
    const body = addBody(new Body(holder, { m: m.m, tm: m.tm, air: m.air, el: m.el, pts: boxPoints(min, max), com, drop: (B) => { FX.scene.remove(B.obj); B.obj.traverse((q) => q.geometry?.dispose()); }, onHit: (B, h) => { if (h > 2.5 && !(B.quiet > performance.now())) { B.quiet = performance.now() + 250; this.sound(o, clamp(h / 12, 0.2, 1)); if (this.kindOf(o) === 'metal' && FX.near(B.p.x, B.p.z, 60)) FX.sparks(B.p.x, B.p.y - 0.2, B.p.z, 4, 0, 0, 2); } } }));
    body.item = o; return body;
  }

  // BreakObject_c: предмет разлетается на куски, они падают, отскакивают и исчезают
  smash(o, faces) {
    const m = o.m;
    if (FX.ready && o.parts?.length && FX.near(o.x, o.z, 160)) {
      const fade = { value: 1 }, { out, mats } = this.meshes(o, fade, faces), M = this.matrix(o).clone(), bv = m.bv || [0, 0.1, 0, 0.07], rnd = () => rand(-1, 1) * bv[3], g = new THREE.Group();
      const pos = new THREE.Vector3().setFromMatrixPosition(M), y = this.col.floor(o.x, o.z, o.y + m.box[1] + 0.25, 0.6) ?? o.y + m.box[1];
      const pieces = out.map((q) => {
        q.position.copy(q.userData.at).applyMatrix4(M); q.quaternion.setFromRotationMatrix(M); g.add(q);
        return { q, v: new THREE.Vector3(bv[0] + rnd(), bv[1] + rnd(), bv[2] + rnd()), ax: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(), w: rand(3, 6) * Math.PI / 180, face: randi(0, 2), rest: false };
      });
      FX.scene.add(g); this.breaking.push({ o, g, pieces, mats, fade, floor: y, t: 0, life: faces ? 96 + randi(0, 32) : randi(256, 288), faces, spk: m.spk });
      if (FX.near(pos.x, pos.z, 80)) for (let i = 0; i < 3; i++) FX.smoke(pos.x + rand(-1, 1), y + 0.4, pos.z + rand(-1, 1), { alpha: 0.22, size: 0.7, life: 1.2, tone: 0.3, up: 0.7 });
      if (this.breaking.length > 14) this.endBreak(this.breaking.shift());
    }
    this.take(o);
  }
  endBreak(b) { FX.scene?.remove(b.g); for (const p of b.pieces) p.q.geometry.dispose(); for (const m of b.mats) m.dispose(); }
  stepBreaks(ts) {
    const up = A.set(0, 1, 0).clone();
    for (let i = this.breaking.length - 1; i >= 0; i--) {
      const b = this.breaking[i]; b.t += ts; if (b.t >= b.life) { this.endBreak(b); this.breaking.splice(i, 1); continue; }
      b.fade.value = Math.min(1, (b.life - b.t) * (b.faces ? 8 : 2) / 255);
      for (const p of b.pieces) {
        if (p.rest) continue;
        p.v.y -= 0.008 * ts; p.q.position.addScaledVector(p.v, ts);
        if (b.t < 5) p.q.quaternion.multiply(Q.setFromAxisAngle(p.ax, p.w * ts * 4));
        else { // на лету кусок поворачивается плашмя
          B.setFromMatrixColumn(M4.makeRotationFromQuaternion(p.q.quaternion), p.face); const an = Math.acos(clamp(B.dot(up), -1, 1));
          if (an > 0.01) p.q.quaternion.premultiply(Q.setFromAxisAngle(B.cross(up).normalize(), Math.min(an, an * ts / 20)));
        }
        const f = b.floor + 0.04; if (p.q.position.y > f || p.v.y > 0) continue;
        p.q.position.y = f; const s = p.v.length();
        if (s < 0.05) { p.rest = true; continue; }
        p.v.y = -p.v.y * 0.85 * 0.5; p.v.multiplyScalar(0.8);
        if (FX.near(p.q.position.x, p.q.position.z, 50)) { FX.smoke(p.q.position.x, f, p.q.position.z, { alpha: 0.14, size: 0.3, life: 0.7, tone: 0.3, up: 0.4 }); if (b.spk) FX.sparks(p.q.position.x, f, p.q.position.z, 3, 0, 0, 2); }
      }
    }
  }

  // Машина упёрлась в предмет: (ux, uz) — от предмета к машине, (rx, rz) — точка от центра машины.
  // → 'wall' стоит как стена, 'gone' предмета больше нет, 'pass' не задет
  car(v, o, ux, uz, rx, rz) {
    const m = o.m, [vx, vz] = v.speedAt(rx, rz), vn = -(vx * ux + vz * uz); if (vn <= 0) return 'pass';
    const im = v.invMass(ux, uz, rx, rz), J = 1.05 * vn / im, I = J / U, bike = v.spec.kind === 'bike', at = new THREE.Vector3(v.x + rx, v.y + 0.6, v.z + rz), dir = new THREE.Vector3(-ux, 0, -uz), own = v.kind !== 'remote';
    if (I * (bike ? 3 : 1) > MIN_HIT && this.damage(o, I * (bike ? 3 : 1), at, dir)) { // разбил и едет дальше: ему досталась половина удара
      if (own) { const k = J / (2 * m.mul); v.kick(ux * k, uz * k, rx, rz); v.impact(ux, uz, rx, rz, k, null); }
      return 'gone';
    }
    if (m.up >= SOLID || I <= m.up || m.m >= HEAVY) return 'wall';
    const body = this.loose(o); this.sound(o, clamp(I / 300, 0.3, 1));
    if (own && m.up > 200) { const k = 0.2 * J; v.kick(ux * k, uz * k, rx, rz); }
    if (body) { // дальше — обычный удар двух тел
      const r = at.clone().sub(body.p), n = dir, [cx, cz] = v.speedAt(rx, rz), w2 = -(cx * ux + cz * uz), arm = A.crossVectors(r, n).lengthSq(), k = 1.05 * Math.max(0, w2) / (im + 1 / body.m + arm / body.tm);
      body.push(k, n, r); body.v.y += clamp(w2 * 0.06, 0, 2); body.skip = v; body.skipT = 0.5;
      if (own) { v.kick(ux * k, uz * k, rx, rz); v.impact(ux, uz, rx, rz, k, null); }
    }
    return 'gone';
  }
  // Проход машины: предметы на пути. (cx, cz) — центр круга кузова. → true, если что-то убрали с дороги
  sweep(v, cx, cz, y, fwd) {
    if (Math.abs(v.speed) + Math.abs(v.slx) + Math.abs(v.slz) < 0.3) return false;
    let any = false;
    for (let i = 0; i < 4; i++) {
      const h = this.col.touch(cx, cz, v.radius, y, 0.12, Math.max(1.3, v.spec.h * 0.8)); if (!h) break;
      const [rx, rz] = v.contact(h.ux, h.uz, fwd), r = this.car(v, h.o, h.ux, h.uz, rx, rz);
      if (r !== 'gone') break; any = true;
    }
    return any;
  }
  // Пуля: → true, если попала в предмет
  shot(o, at, dir) {
    const m = o.m; if (o.gone) return false;
    if (m.boom && m.eff === 20) { this.damage(o, 151, at, dir); return true; }
    this.damage(o, m.gun === 1 ? 151 : m.gun === 2 ? 151 * (m.sm || 1) : 50, at, dir); return true;
  }
  blast(x, y, z, r, force = 300) {
    for (const o of this.around(x, z, r)) {
      if (o.gone) continue; const p = this.center(o), d = Math.hypot(p.x - x, p.y - y, p.z - z); if (d >= r) continue;
      const k = FX.force(d, r), m = o.m, dir = p.clone().sub(new THREE.Vector3(x, y, z)).normalize(); dir.y = Math.max(dir.y, 0.2);
      if (m.boom) { setTimeout(() => { if (o.parts) this.damage(o, 151); }, rand(150, 500)); continue; }
      const free = force > m.up && m.m < HEAVY || m.sp === FENCE || m.eff >= 200 && m.up >= SOLID;
      if (!free) { this.damage(o, k); continue; }
      if (this.damage(o, k * force, p, dir)) continue;
      const b = m.m < HEAVY && m.up < SOLID && this.loose(o); if (b) { b.v.addScaledVector(dir, k * force / 1400 * U); b.w.set(rand(-2, 2), rand(-1, 1), rand(-2, 2)).multiplyScalar(k); }
    }
  }
  *around(x, z, r) {
    const c = this.map.cell, x0 = Math.floor((x - r) / c) - 1, x1 = Math.floor((x + r) / c) + 1, z0 = Math.floor((z - r) / c) - 1, z1 = Math.floor((z + r) / c) + 1;
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) for (const o of this.cells.get(i + '_' + j) || []) if (Math.hypot(o.x - x, o.z - z) < r + 4) yield o;
  }

  update(dt, x, z) {
    this.stepBreaks(dt / STEP);
    // чужие машины сбивают предметы и здесь; лёгкое разлетается от ног
    for (const v of G.vehicles) if (v.kind === 'remote' && Math.abs(v.speed) > 1.5 && Math.hypot(v.x - x, v.z - z) < 120) for (const s of [1, -1]) { const e = v.spec.len * 0.28 * s; this.sweep(v, v.x + Math.sin(v.ry) * e, v.z + Math.cos(v.ry) * e, v.y, e); }
    const pl = G.player;
    if (pl && !pl.vehicle && pl.speed > 0.5) {
      const h = this.col.touch(pl.x, pl.z, 0.5, pl.y, 0.1, 1.5);
      if (h && h.o.m.up <= 0 && h.o.m.m < 300) { const b = this.loose(h.o); if (b) b.push(b.m * Math.min(3, pl.speed * 0.6), A.set(-h.ux, 0.25, -h.uz).normalize().clone(), new THREE.Vector3(0, 0.1, 0)); }
    }
    if ((this.t -= dt) > 0) return; this.t = 1;
    // вернуть на место то, что далеко и вне поля зрения
    for (const o of [...this.out]) { const d = Math.hypot(o.x - x, o.z - z); if (d < BACK) continue; dropBodies((b) => b.item === o); this.restore(o); }
  }
}
