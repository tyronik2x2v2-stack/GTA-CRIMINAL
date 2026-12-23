// Эффекты аварий: дым, огонь, искры, осколки стекла, обломки, отлетающие детали и взрыв.
// Всё рисуется пакетно (один draw call на слой), частицы считаются на CPU.
import * as THREE from '../lib/three.module.min.js';
import { G, clamp, rand } from './state.js';
import { updateBodies } from './rigid.js';

const VERT = `
attribute vec3 iPos; attribute float iSize; attribute vec4 iColor; attribute float iRot;
varying vec2 vUv; varying vec4 vColor;
void main(){
  vUv = uv; vColor = iColor;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  float c = cos(iRot), s = sin(iRot);
  vec2 q = position.xy * iSize;
  mv.xy += vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = `
varying vec2 vUv; varying vec4 vColor;
void main(){
  vec2 p = vUv * 2.0 - 1.0;
  float d = dot(p, p);
  if (d > 1.0) discard;
  float a = 1.0 - d; a *= a;
  gl_FragColor = vec4(vColor.rgb, vColor.a * a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// ---------- Спрайты-частицы (дым, огонь, искры) ----------
class Sprites {
  constructor(scene, max, additive, order) {
    this.max = max; this.n = 0;
    const f = (k) => new Float32Array(max * k);
    this.p = f(3); this.v = f(3); this.s0 = f(1); this.gr = f(1);
    this.c0 = f(4); this.c1 = f(4); this.life = f(1); this.age = f(1);
    this.rot = f(1); this.spin = f(1); this.drag = f(1); this.ay = f(1);
    this.oSize = f(1); this.oCol = f(4);
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    const attr = (arr, k) => { const a = new THREE.InstancedBufferAttribute(arr, k); a.setUsage(THREE.DynamicDrawUsage); return a; };
    this.aPos = attr(this.p, 3); this.aSize = attr(this.oSize, 1); this.aCol = attr(this.oCol, 4); this.aRot = attr(this.rot, 1);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iSize', this.aSize);
    g.setAttribute('iColor', this.aCol); g.setAttribute('iRot', this.aRot);
    g.instanceCount = 0;
    this.geo = g;
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
    scene.add(this.mesh);
  }
  // o: { x,y,z, vx,vy,vz, size, grow, c0:[r,g,b,a], c1:[r,g,b,a], life, spin, drag, ay }
  add(o) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p[i * 3] = o.x; this.p[i * 3 + 1] = o.y; this.p[i * 3 + 2] = o.z;
    this.v[i * 3] = o.vx || 0; this.v[i * 3 + 1] = o.vy || 0; this.v[i * 3 + 2] = o.vz || 0;
    this.s0[i] = o.size; this.gr[i] = o.grow || 0;
    for (let k = 0; k < 4; k++) { this.c0[i * 4 + k] = o.c0[k]; this.c1[i * 4 + k] = (o.c1 || o.c0)[k]; }
    this.life[i] = o.life; this.age[i] = 0;
    this.rot[i] = Math.random() * 6.28; this.spin[i] = o.spin || 0;
    this.drag[i] = o.drag || 0; this.ay[i] = o.ay || 0;
  }
  move(from, to) {
    const cp = (a, k) => { for (let j = 0; j < k; j++) a[to * k + j] = a[from * k + j]; };
    cp(this.p, 3); cp(this.v, 3); cp(this.s0, 1); cp(this.gr, 1); cp(this.c0, 4); cp(this.c1, 4);
    cp(this.life, 1); cp(this.age, 1); cp(this.rot, 1); cp(this.spin, 1); cp(this.drag, 1); cp(this.ay, 1);
  }
  update(dt) {
    for (let i = 0; i < this.n;) {
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) { this.n--; if (i !== this.n) this.move(this.n, i); continue; }
      const k = a / this.life[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      const i3 = i * 3;
      this.v[i3] *= dr; this.v[i3 + 1] = this.v[i3 + 1] * dr + this.ay[i] * dt; this.v[i3 + 2] *= dr;
      this.p[i3] += this.v[i3] * dt; this.p[i3 + 1] += this.v[i3 + 1] * dt; this.p[i3 + 2] += this.v[i3 + 2] * dt;
      this.rot[i] += this.spin[i] * dt;
      this.oSize[i] = this.s0[i] + this.gr[i] * a;
      for (let j = 0; j < 4; j++) this.oCol[i * 4 + j] = this.c0[i * 4 + j] + (this.c1[i * 4 + j] - this.c0[i * 4 + j]) * k;
      i++;
    }
    this.geo.instanceCount = this.n;
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aCol.needsUpdate = this.aRot.needsUpdate = true;
  }
}

// ---------- Мелкие обломки и осколки (3D-кусочки) ----------
class Debris {
  constructor(scene, max) {
    this.max = max; this.n = 0;
    this.d = [];
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.4 }), max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color('#888'));
    this.mesh.castShadow = false;
    scene.add(this.mesh);
    this.o = new THREE.Object3D();
    this.col = new THREE.Color();
  }
  add(o) {
    if (this.d.length >= this.max) this.d.shift();
    this.d.push({ ...o, rx: Math.random() * 6, ry: Math.random() * 6, rz: Math.random() * 6, age: 0 });
  }
  update(dt) {
    const d = this.d, w = G.world;
    for (let i = d.length - 1; i >= 0; i--) {
      const p = d[i];
      p.age += dt;
      if (p.age > p.life) { d.splice(i, 1); continue; }
      p.vy -= 9.8 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.rx += p.ax * dt; p.ry += p.ay * dt; p.rz += p.az * dt;
      const floor = (w ? w.groundY(p.x, p.z, w.gta ? p.y + 0.3 : undefined) : 0) + p.sy * 0.5;
      if (p.y < floor) {
        p.y = floor;
        if (p.vy < -1.5) p.vy *= -0.32; else p.vy = 0;
        p.vx *= 0.72; p.vz *= 0.72; p.ax *= 0.5; p.ay *= 0.5; p.az *= 0.5;
      }
    }
    const m = this.mesh, o = this.o;
    for (let i = 0; i < d.length; i++) {
      const p = d[i];
      const fade = clamp((p.life - p.age) / 1.2, 0, 1);
      o.position.set(p.x, p.y, p.z);
      o.rotation.set(p.rx, p.ry, p.rz);
      o.scale.set(p.sx * fade, p.sy * fade, p.sz * fade);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
      m.setColorAt(i, this.col.set(p.color));
    }
    m.count = d.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }
}

// ---------- Основной объект ----------
const CAP = { low: 140, medium: 300, high: 600 };
const SMOKE_GRAY = [0.42, 0.42, 0.44, 0.5], SMOKE_FADE = [0.55, 0.55, 0.57, 0];
const SMOKE_DARK = [0.06, 0.06, 0.07, 0.72], SMOKE_DARK_FADE = [0.12, 0.12, 0.13, 0];

export const FX = {
  ready: false,
  scene: null,
  emitters: new Set(),
  movers: new Set(),
  jets: [],

  init(scene) {
    if (this.ready) return;
    try {
      const q = CAP[G.settings?.graphics] || CAP.medium;
      this.scene = scene;
      this.smokeL = new Sprites(scene, q, false, 6);
      this.fireL = new Sprites(scene, q, true, 7);
      this.debris = new Debris(scene, Math.round(q * 0.6));
      this.ready = true;
      // собственный цикл: игровой код трогать не нужно
      let last = performance.now();
      const loop = (t) => {
        requestAnimationFrame(loop);
        const dt = Math.min(0.05, (t - last) / 1000); last = t;
        if (!G.paused && dt > 0) { try { this.update(dt); } catch (e) { console.warn('FX', e); } }
      };
      requestAnimationFrame(loop);
    } catch (e) { console.warn('FX: отключено', e); }
  },

  // Вызывается из главного цикла
  update(dt) {
    if (!this.ready) return;
    this.smokeL.update(dt); this.fireL.update(dt); this.debris.update(dt);
    updateBodies(dt); // оторванные детали и сбитые предметы
    if (this.jets.length) this.updateJets(dt);
    // машины без водителя после удара докатываются и крутятся до остановки
    for (const v of this.movers) {
      if (v.disposed || v.driver || !(v.moving() || v.air)) this.movers.delete(v); else v.drive(dt, 0, 0, true);
    }
    for (const v of this.emitters) {
      if (!v.dmg || v.disposed || !v.dmg.fxUpdate(dt)) this.emitters.delete(v);
    }
  },
  track(v) { if (this.ready) this.emitters.add(v); },

  near(x, z, r = 140) {
    const c = G.camera?.position;
    return !c || Math.hypot(c.x - x, c.z - z) < r;
  },

  smoke(x, y, z, { dark = false, tone = null, alpha = 0.5, size = 0.5, life = 2, up = 1.6, spread = 0.5 } = {}) {
    if (!this.ready) return;
    // tone: 0 — белый пар, 1 — чёрный дым
    const c = tone == null ? 0 : 0.85 - 0.79 * tone;
    this.smokeL.add({
      x, y, z, vx: rand(-spread, spread), vy: up * rand(0.7, 1.2), vz: rand(-spread, spread),
      size, grow: size * 1.1, c0: tone != null ? [c, c, c, alpha] : dark ? SMOKE_DARK : SMOKE_GRAY, c1: tone != null ? [c, c, c, 0] : dark ? SMOKE_DARK_FADE : SMOKE_FADE,
      life: life * rand(0.8, 1.2), spin: rand(-0.8, 0.8), drag: 0.4, ay: 0.3,
    });
  },
  flame(x, y, z, size = 0.5) {
    if (!this.ready) return;
    this.fireL.add({
      x: x + rand(-0.15, 0.15), y, z: z + rand(-0.15, 0.15), vx: rand(-0.3, 0.3), vy: rand(1.4, 2.6), vz: rand(-0.3, 0.3),
      size, grow: -size * 0.5, c0: [1, 0.72, 0.25, 0.9], c1: [0.9, 0.18, 0.03, 0], life: rand(0.4, 0.8), spin: rand(-2, 2), drag: 0.5,
    });
  },
  sparks(x, y, z, n = 8, vx = 0, vz = 0, spread = 4) {
    if (!this.ready) return;
    for (let i = 0; i < n; i++) {
      this.fireL.add({
        x, y, z, vx: vx + rand(-spread, spread), vy: rand(0.5, 4), vz: vz + rand(-spread, spread),
        size: rand(0.05, 0.12), grow: 0, c0: [1, 0.85, 0.4, 1], c1: [1, 0.3, 0.05, 0], life: rand(0.25, 0.6), ay: -9, drag: 0.8,
      });
    }
  },
  // осколки стекла: (nx,nz) — куда летят
  shards(x, y, z, n = 20, nx = 0, nz = 0) {
    if (!this.ready) return;
    for (let i = 0; i < n; i++) {
      const s = rand(0.03, 0.09);
      this.debris.add({
        x: x + rand(-0.3, 0.3), y: y + rand(-0.15, 0.15), z: z + rand(-0.3, 0.3),
        vx: nx * rand(1, 5) + rand(-2, 2), vy: rand(0.5, 3.5), vz: nz * rand(1, 5) + rand(-2, 2),
        ax: rand(-12, 12), ay: rand(-12, 12), az: rand(-12, 12), sx: s * 1.6, sy: 0.01 + s * 0.15, sz: s,
        color: Math.random() < 0.5 ? '#cfe6f2' : '#8fb4c8', life: rand(5, 9),
      });
    }
    this.sparks(x, y, z, 4, nx * 2, nz * 2, 1.5);
  },
  chunks(x, y, z, n = 6, color = '#333', speed = 5) {
    if (!this.ready) return;
    for (let i = 0; i < n; i++) {
      const s = rand(0.06, 0.2);
      this.debris.add({
        x, y, z, vx: rand(-speed, speed), vy: rand(1, speed * 0.9), vz: rand(-speed, speed),
        ax: rand(-9, 9), ay: rand(-9, 9), az: rand(-9, 9), sx: s * rand(1, 2), sy: s * rand(0.4, 1), sz: s,
        color, life: rand(6, 11),
      });
    }
  },

  // Струи: горящее топливо после взрыва и вода из сбитого гидранта
  jet(o) { if (this.ready) { this.jets.push({ t: 0, n: 0, ...o }); if (this.jets.length > 12) this.jets.shift(); } },
  updateJets(dt) {
    for (let i = this.jets.length - 1; i >= 0; i--) {
      const j = this.jets[i]; j.t += dt; if (j.t > j.life) { this.jets.splice(i, 1); continue; }
      if (!this.near(j.x, j.z, 90)) continue;
      j.n += dt * (j.water ? 60 : 45);
      while (j.n >= 1) {
        j.n--;
        if (j.water) { const a = Math.random() * 6.28, s = rand(0.2, 1.1); this.smokeL.add({ x: j.x, y: j.y, z: j.z, vx: Math.cos(a) * s, vy: rand(8, 11), vz: Math.sin(a) * s, size: rand(0.18, 0.35), grow: 0.55, c0: [0.8, 0.88, 0.95, 0.5], c1: [0.85, 0.92, 0.98, 0], life: rand(0.9, 1.3), ay: -16, drag: 0.1 }); }
        else { // капля горящего топлива летит по дуге и оставляет след
          const T = j.t, x = j.x + j.vx * T, y = j.y + j.vy * T - 10 * T * T, z = j.z + j.vz * T;
          this.fireL.add({ x, y, z, vx: rand(-0.4, 0.4), vy: rand(0, 0.8), vz: rand(-0.4, 0.4), size: rand(0.35, 0.7), grow: -0.3, c0: [1, 0.75, 0.3, 0.9], c1: [0.9, 0.2, 0.03, 0], life: rand(0.35, 0.8), spin: rand(-2, 2) });
        }
      }
    }
  },

  // Взрыв (CExplosion): радиус 9, урон людям 250·k, машинам 1100·k. opts.vehicle — взорвавшаяся машина, opts.quiet — без урона
  explosion(x, y, z, opts = {}) {
    const pl = G.player, r = opts.r || 9;
    if (this.ready) {
      this.fireL.add({ x, y: y + 0.6, z, size: 9, grow: 5, c0: [1, 0.9, 0.6, 0.9], c1: [1, 0.4, 0.1, 0], life: 0.28 });
      for (let i = 0; i < 26; i++) {
        const a = Math.random() * 6.28, s = rand(1, 7), up = rand(0.5, 6);
        this.fireL.add({
          x: x + rand(-0.8, 0.8), y: y + rand(0.2, 1.2), z: z + rand(-0.8, 0.8), vx: Math.cos(a) * s, vy: up, vz: Math.sin(a) * s,
          size: rand(1.6, 3.4), grow: rand(0.5, 1.8), c0: [1, 0.75, 0.3, 0.95], c1: [0.8, 0.12, 0.02, 0], life: rand(0.55, 1.3), spin: rand(-2, 2), drag: 1.2,
        });
      }
      for (let i = 0; i < 16; i++) {
        const a = Math.random() * 6.28, s = rand(0.5, 3);
        this.smokeL.add({
          x: x + rand(-1, 1), y: y + rand(0.5, 1.5), z: z + rand(-1, 1), vx: Math.cos(a) * s, vy: rand(2, 6), vz: Math.sin(a) * s,
          size: rand(2.2, 4), grow: rand(1.5, 2.6), c0: SMOKE_DARK, c1: SMOKE_DARK_FADE, life: rand(2.6, 4.6), spin: rand(-0.5, 0.5), drag: 0.6, ay: 0.2,
        });
      }
      this.sparks(x, y + 0.8, z, 40, 0, 0, 9);
      this.chunks(x, y + 0.8, z, 14, '#2b2b2e', 9);
      for (let i = 0, k = opts.vehicle ? 3 : 0; i < k; i++) { const a = Math.random() * 6.28, s = rand(3, 7); this.jet({ x, y: y + 0.5, z, vx: Math.cos(a) * s, vy: rand(9, 14), vz: Math.sin(a) * s, life: rand(0.9, 1.4) }); }
    }
    if (G.sfx?.explode) G.sfx.explode({ x, y, z }); else { G.sfx?.crash?.(1); G.sfx?.hit?.(); }
    if (opts.quiet) return;
    if (pl) {
      const d = Math.hypot(pl.x - x, pl.z - z);
      pl.shake = Math.max(pl.shake || 0, clamp(5 - d * 0.1, 0, 5));
      if (!G.gp?.dead) {
        const d3 = Math.hypot(d, (pl.y || 0) + 1 - y);
        if (opts.vehicle && pl.vehicle === opts.vehicle) pl.hurt(300, 'Взрыв автомобиля');
        else if (!pl.vehicle && d3 < r) pl.hurt(Math.round(250 * this.force(d3, r)), opts.vehicle ? 'Взрыв автомобиля' : 'Взрыв');
      }
    }
    for (const p of G.peds) {
      if (p.vehicle || p.down > 0) continue;
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      if (d < r && Math.abs((p.y || 0) - y) < r) { const k = this.force(d, r); G.ai?.knockDown?.(p, 14); p.health -= 250 * k; if (d > 0.1) for (let i = 0; i < 6; i++) p.move((dx / d) * k * 0.6, (dz / d) * k * 0.6); }
      else if (d < 25 && G.ai) { p.flee = Math.max(p.flee || 0, 8); }
    }
    this.blast(x, y, z, r, { skip: opts.vehicle });
  },
  // сила взрыва на расстоянии d: полная до половины радиуса, дальше спадает до нуля
  force: (d, r) => clamp(2 * (r - d) / r, 0, 1),
  // Машины и предметы улицы в радиусе взрыва
  blast(x, y, z, r = 9, { skip = null, force = 300 } = {}) {
    for (const o of [...G.vehicles]) {
      if (o === skip || o.kind === 'remote' || o.disposed) continue;
      const d = Math.hypot(o.x - x, o.y + 0.5 - y, o.z - z);
      if (d < r) o.dmg.blast(this.force(d, r), x, z, force);
    }
    G.world?.map?.breaks?.blast(x, y, z, r, force);
  },
};
