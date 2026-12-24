// Новый год: подарки на улицах и под ёлкой, салюты, бенгальские огни, снежки и окно праздника.
// Что найдено и что внутри, решает сервер (server/holiday.js); здесь — модели, эффекты и подбор.
import * as THREE from '../lib/three.module.min.js';
import { mergeGeometries } from '../lib/addons/utils/BufferGeometryUtils.js';
import { G, clamp, rand, fmtMoney } from './state.js';
import { el, esc, svg } from './podium.js';
import { Wide, tile, btn, ic } from './store.js';
import { ITEMS } from './items.js';
import { isNewYear, isWinter } from './winter.js';
import { BIG } from './newyear-places.js';
import { notify, $ } from './ui.js';
import { chat } from './chat.js';
import { sfx, bellNote } from './audio.js';
import { banner, moneyWhy } from './hud.js';
import { FX } from './fx.js';
import { swing } from './fight.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), C = (c) => new THREE.Color(c), D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const I = { gift: 'M4 9h16v4H4zM5.5 13h13v8h-13zM12 9v12M12 9C8 9 6.5 7.5 7 5.5S10.5 4 12 9M12 9c4 0 5.5-1.5 5-3.5S13.5 4 12 9', tree: 'M12 2 7 9h3l-4.5 6H10v0L4 20h16l-6-5h4.5L14 9h3zM12 20v2.5' };
const SEE = 130, MAX = 26, TAKE = 1.7;

// ---------- подарок: коробка с лентой ----------
function giftGeo() {
  const b = (x, y, z, px, py, pz) => new THREE.BoxGeometry(x, y, z).translate(px, py, pz), loop = (s) => new THREE.TorusGeometry(0.085, 0.022, 6, 14).scale(1, 0.75, 1).rotateY(0.5 * s).rotateZ(-0.75 * s).translate(0.085 * s, 0.515, 0);
  return [mergeGeometries([b(0.46, 0.36, 0.46, 0, 0.18, 0), b(0.5, 0.09, 0.5, 0, 0.4, 0)]), mergeGeometries([b(0.09, 0.455, 0.515, 0, 0.2285, 0), b(0.515, 0.455, 0.09, 0, 0.2285, 0), loop(1), loop(-1)])];
}
const PAPER = ['#d6172c', '#1668c9', '#0f9a53', '#8f2bc9', '#e8821a'].map(C), RIBBON = ['#ffd75a', '#ffffff', '#ffd75a', '#ffe08a', '#ffffff'].map(C);

// ---------- салют: залп — облако точек, движение считает видеокарта ----------
const S = 110, TAIL = 4, N = S * TAIL, HUES = ['#ff3b4e', '#ffb52e', '#38e07b', '#3fa7ff', '#ff62d0', '#c58bff', '#fff1c4'].map(C);
class Sky {
  constructor(scene) {
    this.scene = scene; this.free = []; this.live = []; this.rockets = []; this.queue = [];
    this.vs = 'attribute vec3 v; attribute vec4 c; attribute float lag; uniform float t,h,life; varying vec3 vC; varying float vA;\nvoid main(){ float k=t/life, q=max(0.,t-lag*(.045+.05*k)), e=1.-exp(-2.6*q); vec3 p=position+v*e/2.6*(1.+.25*q); p.y-=(1.1+c.w*1.6)*q*q; vec4 m=modelViewMatrix*vec4(p,1.); gl_Position=projectionMatrix*m; float tw=k>.55?.55+.45*sin(t*38.+c.w*90.):1.; vA=(1.-smoothstep(.5,1.,k))*tw*(1.-lag*.2); vC=c.rgb*(1.+1.6*exp(-5.*t)); gl_PointSize=clamp(h*(.72-.3*k)*(1.-lag*.17)/max(1.,-m.z),2.4,34.); }';
    this.fs = 'varying vec3 vC; varying float vA; void main(){ float d=length(gl_PointCoord-.5)*2.; if(d>1.) discard; float g=(1.-d)*(1.-d); gl_FragColor=vec4(mix(vC,vec3(1.),g*.55),1.)*(vA*(g+.35*step(d,.45))); }';
  }
  make() {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('v', new THREE.BufferAttribute(new Float32Array(N * 3), 3)); g.setAttribute('c', new THREE.BufferAttribute(new Float32Array(N * 4), 4)); g.setAttribute('lag', new THREE.BufferAttribute(Float32Array.from({ length: N }, (_, i) => i % TAIL), 1));
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, h: { value: 400 }, life: { value: 2.6 } }, vertexShader: this.vs, fragmentShader: this.fs }), p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 8; return p;
  }
  burst(x, y, z, rnd) {
    const p = this.free.pop() || (this.live.length < 14 ? this.make() : null); if (!p) return; const v = p.geometry.attributes.v.array, c = p.geometry.attributes.c.array, kind = rnd() * 6 | 0, a = HUES[rnd() * HUES.length | 0], b = rnd() < 0.5 ? HUES[rnd() * HUES.length | 0] : a, R = 17 + rnd() * 9, tilt = rnd() * 3, gold = kind === 4;
    for (let i = 0; i < S; i++) {
      let q = i / S * Math.PI * 2, X, Y, Z, k = 1, col = i % 3 ? a : b;
      if (kind === 2 && i < S * 0.6) { q = (i / (S * 0.6)) * Math.PI * 2; X = Math.cos(q) * 1.15; Z = Math.sin(q) * Math.cos(tilt) * 1.15; Y = Math.sin(q) * Math.sin(tilt) * 1.15; col = b; } // кольцо
      else if (kind === 3) { const s = Math.sin(q), fx = Math.cos(tilt), fz = Math.sin(tilt), hx = s * s * s; X = hx * fx; Z = hx * fz; Y = (13 * Math.cos(q) - 5 * Math.cos(2 * q) - 2 * Math.cos(3 * q) - Math.cos(4 * q)) / 16; k = 0.94 + 0.08 * rnd(); col = HUES[rnd() < 0.7 ? 0 : 4]; } // сердце
      else { const u = rnd() * 2 - 1, w = rnd() * 6.283, s = Math.sqrt(1 - u * u); X = Math.cos(w) * s; Y = u; Z = Math.sin(w) * s; k = kind === 1 && i % 2 ? 0.5 : 0.82 + rnd() * 0.2; if (kind === 1 && i % 2) col = b; }
      if (gold) { col = HUES[1]; k *= 0.95; } const w = gold ? 0.6 + rnd() * 0.4 : rnd() * 0.45;
      for (let j = i * TAIL, n = j + TAIL; j < n; j++) { v[j * 3] = X * R * k; v[j * 3 + 1] = Y * R * k; v[j * 3 + 2] = Z * R * k; c[j * 4] = col.r; c[j * 4 + 1] = col.g; c[j * 4 + 2] = col.b; c[j * 4 + 3] = w; } // звезда и её хвост
    }
    p.geometry.attributes.v.needsUpdate = p.geometry.attributes.c.needsUpdate = true; p.position.set(x, y, z); p.material.uniforms.t.value = 0; p.material.uniforms.life.value = gold ? 3.6 : 2.3 + rnd() * 0.6; this.scene.add(p); this.live.push(p);
    const o = { x, y, z }, d = G.camera.position.distanceTo(p.position); sfx.sound?.('explode_far', { gain: 0.85, rate: 1.25 + rnd() * 0.4, at: o, range: 420, delay: d / 340, wet: 0.4 }); if (kind % 2) sfx.sound?.('tail_smg', { gain: 0.3, rate: 1.6, at: o, range: 300, delay: d / 340 + 0.35, wet: 0.3 });
  }
  rocket(x, y, z, rnd, dx = 0, dz = 0) { const up = 24 + rnd() * 12; this.rockets.push({ x, y, z, vx: (rnd() - 0.5) * 7 + dx, vz: (rnd() - 0.5) * 7 + dz, up, t: 0, T: 0.95 + rnd() * 0.35, rnd, n: 0 }); sfx.sound?.('whoosh_0', { gain: 0.55, rate: 0.8 + rnd() * 0.5, at: { x, y, z }, range: 90 }); }
  // n залпов с промежутком gap; seed одинаков у всех, поэтому и салют у всех одинаковый
  start(x, y, z, seed, n, gap, wide = 0.6, dx = 0, dz = 0) { let s = seed | 0; const rnd = () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0; return ((s ^ (s >>> 14)) >>> 0) / 4294967296; }; for (let i = 0; i < n; i++) this.queue.push({ t: 0.8 + i * gap + (rnd() - 0.5) * gap * 0.5, x: x + (rnd() - 0.5) * wide, y, z: z + (rnd() - 0.5) * wide, rnd, dx, dz }); }
  update(dt) {
    const h = G.renderer.domElement.height;
    for (let i = this.queue.length; i--;) { const q = this.queue[i]; if ((q.t -= dt) <= 0) { this.queue.splice(i, 1); this.rocket(q.x, q.y, q.z, q.rnd, q.dx, q.dz); } }
    for (let i = this.rockets.length; i--;) {
      const r = this.rockets[i]; r.t += dt; const k = Math.min(1, r.t / r.T), y = r.y + r.up * (1 - (1 - k) * (1 - k)), x = r.x + r.vx * r.t, z = r.z + r.vz * r.t; r.n += dt * 45;
      while (r.n >= 1 && FX.ready) { r.n--; FX.fireL.add({ x: x + rand(-0.06, 0.06), y: y - rand(0, 0.5), z: z + rand(-0.06, 0.06), vx: rand(-0.5, 0.5), vy: rand(-4, -1), vz: rand(-0.5, 0.5), size: rand(0.16, 0.34), grow: -0.15, c0: [1, 0.8, 0.45, 0.95], c1: [1, 0.35, 0.1, 0], life: rand(0.25, 0.5), drag: 1 }); }
      if (k >= 1) { this.rockets.splice(i, 1); this.burst(x, y, z, r.rnd); }
    }
    for (let i = this.live.length; i--;) { const p = this.live[i], u = p.material.uniforms; u.t.value += dt; u.h.value = h; if (u.t.value >= u.life.value) { this.live.splice(i, 1); this.scene.remove(p); this.free.push(p); } }
  }
}

// «В лесу родилась ёлочка» (Л. Бекман, 1905): строки по восемь долей, 0 — нота тянется
const g = 392, a = 440, c = 523.25, d = 587.33, e = 659.25, f = 698.46, q = 784, SONG = [g, e, e, d, e, c, g, g, g, e, e, f, d, q, 0, 0, q, a, a, f, f, e, d, c, g, e, e, d, e, c, 0, 0];

class Holiday extends Wide {
  s = null; got = new Set(); wait = 0; t = 0; balls = []; fires = []; boxes = []; cool = 0; songT = 0; songI = 0; showT = 0; tab = 'gift';
  get has() { return !!this.s && !!G.net?.connected; }
  send(m) { if (this.has) G.net.send({ t: 'ny', ...m }); }
  set(s) { this.s = s || null; this.got = new Set(s?.got); this.key = ''; if (s && !this.hello) { this.hello = true; setTimeout(() => { if (!this.s || !isNewYear()) return; chat.sys(`[Новый год] По городам спрятано ${s.spots.length} подарков, каждый день в новых местах. Под большой ёлкой ждёт подарок дня. Меню: телефон → Новый год`); }, 7000); } this.draw(); }

  // ---------- ответы сервера ----------
  gain(m) { const p = G.profile; if (m.money) { moneyWhy('подарок'); p.cash += m.money; sfx.money(); } if (m.inv) for (const [k, n] of Object.entries(m.inv)) p.inv[k] = Math.max(0, (p.inv[k] || 0) + n); if (m.money || m.inv) G.gp.save(); }
  onNet(m) {
    if (m.a === 'snow') { if (G.interior) return; const r = G.remotes.get(m.id); if (r) { swing(r, { set: 'throw', run: true }); this.ball(r, V(+m.v[0] || 0, +m.v[1] || 0, +m.v[2] || 0), r); } return; }
    if (m.a === 'salut') { this.salute(+m.x || 0, +m.y || 0, +m.z || 0, +m.ry || 0, m.s); return; }
    if (m.a === 'sparkler') { const p = m.id === G.playerId ? G.player : G.remotes.get(m.id); if (p) this.sparkle(p); return; }
    if (m.a === 'midnight') { this.showT = 180; banner(`С Новым ${m.year} годом!`, 'Счастья, удачи и ровных дорог', 'lvl'); chat.sys(`С Новым ${m.year} годом! Салют у всех больших ёлок`); sfx.levelup(); return; }
    if (m.a === 'state') { this.set(m.s); if (m.s) notify('Новый день: подарки лежат в новых местах', 'info', 4000); return; }
    this.gain(m); if (m.fresh) this.set(m.fresh); if (m.err) { sfx.deny?.(); notify(m.err, 'err', 3500); return; }
    if (m.a === 'got') { const q = this.s?.spots.find((x) => x[0] === m.i); if (q) this.pop(q[1], q[2], q[3]); this.got.add(m.i); this.wait = 0; this.key = ''; if (m.n && this.s) this.s.n = m.n; if (m.text) { sfx.checkpoint(); notify(`Подарок: ${m.text}`, 'ok', 3800); chat.sys(`[Новый год] В подарке: ${m.text}. Найдено сегодня: ${this.got.size} из ${this.s.spots.length}`); } }
    if (m.a === 'goal') { if (this.s) this.s.ms = m.ms; sfx.levelup(); banner(`${m.n} подарков`, m.text, 'lvl'); chat.sys(`[Новый год] Награда за ${m.n} подарков: ${m.text}`); }
    if (m.a === 'tree') { if (this.s) this.s.tree = true; const b = this.tree(); if (b) this.pop(G.player.x, G.player.y, G.player.z); sfx.levelup(); banner('Подарок под ёлкой', m.text, 'lvl'); chat.sys(`[Новый год] Под ёлкой: ${m.text}. День ${m.days}, завтра будет больше`); }
    if (m.a === 'gift') { banner('Подарок от Деда Мороза', m.text, 'lvl'); chat.sys(`[Новый год] Подарок от Деда Мороза: ${m.text}`); }
    this.draw();
  }
  // салют и бенгальский огонь: на сервере предмет списывает он сам, без сети — игра
  use(k) {
    const p = G.profile, pl = G.player; if (pl.vehicle || G.interior || pl.y > 850) { notify(k === 'salut' ? 'Салют запускают на улице' : 'Огонь зажигают на улице, не в машине', 'err'); return; }
    if (G.net?.isServer) { if (G.net.offline()) return; G.gp.save(); G.net.send({ t: 'ny', a: 'use', k }); chat.me(p.name, k === 'salut' ? 'поджёг фитиль и отошёл' : 'зажёг бенгальский огонь'); return; }
    p.inv[k]--; if (k === 'salut') this.salute(pl.x, pl.y, pl.z, pl.ry, Math.random() * 1e6 | 0); else this.sparkle(pl);
  }

  // ---------- эффекты ----------
  salute(x, y, z, ry, seed) {
    if (!this.sky) return; x += Math.sin(ry) * 2.2; z += Math.cos(ry) * 2.2; y = G.world.groundY(x, z, y + 1) ?? y;
    const o = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.32, 0.38), this.boxMat); o.position.set(x, y + 0.16, z); o.rotation.y = ry; o.castShadow = true; G.scene.add(o); this.boxes.push({ o, t: 13 }); this.sky.start(x, y + 0.35, z, seed, 12, 0.8, 0.4, Math.sin(ry) * 19, Math.cos(ry) * 19); // чуть вперёд: так видно тому, кто зажёг
  }
  sparkle(p) {
    if (!this.sky) return; for (const q of this.fires) if (q.p === p) q.t = 0; if (!this.glowMat) { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); g.translate(32, 32); const r = g.createRadialGradient(0, 0, 0, 0, 0, 32); for (const [k, v] of [[0, '#fff'], [0.12, '#fff3c4'], [0.3, 'rgba(255,190,80,.45)'], [1, 'rgba(255,130,30,0)']]) r.addColorStop(k, v); g.fillStyle = r; g.fillRect(-32, -32, 64, 64); g.strokeStyle = 'rgba(255,240,190,.9)'; for (let i = 0; i < 16; i++) { const u = i * 0.3927, l = i % 2 ? 17 : 29; g.lineWidth = i % 2 ? 0.8 : 1.3; g.beginPath(); g.moveTo(Math.cos(u) * 4, Math.sin(u) * 4); g.lineTo(Math.cos(u) * l, Math.sin(u) * l); g.stroke(); } this.glowMat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, fog: false }); }
    const o = new THREE.Group(), s = new THREE.Sprite(this.glowMat.clone()), k = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.3, 5).translate(0, 0.13, 0), this.boxMat); s.position.y = 0.3; o.add(k, s); G.scene.add(o); this.fires.push({ p, t: 40, n: 0, o, s });
  }
  pop(x, y, z) { if (!FX.ready) return; for (let i = 0; i < 34; i++) { const c = LIGHT[i % LIGHT.length]; FX.fireL.add({ x, y: y + 0.4, z, vx: rand(-2.6, 2.6), vy: rand(1.5, 5), vz: rand(-2.6, 2.6), size: rand(0.08, 0.17), c0: [c.r, c.g, c.b, 1], c1: [c.r, c.g, c.b, 0], life: rand(0.5, 1.1), ay: -6, drag: 1 }); } }

  // ---------- снежки ----------
  get canThrow() { const pl = G.player; return isWinter() && !!G.world?.gta && !!pl && !pl.vehicle && !pl.carry && !G.interior && pl.y < 850 && !G.gp.dead && !G.gp.arrested && !G.duel?.active && !G.weapons?.isGun() && !['cuffed', 'lie', 'swim', 'handsup'].includes(pl.anim) && !pl.busy; }
  snowball() {
    if (!this.canThrow) return false; const pl = G.player; if (this.cool > 0) return true; this.cool = 0.62; const from = this.hand(pl), t = G.weapons.findTarget({ range: 26, wide: 0.05 }), v = V();
    if (t) { const to = V(t.x, (t.y || 0) + 1.25, t.z), T = Math.max(0.12, from.distanceTo(to) / 19); v.set((to.x - from.x) / T, (to.y - from.y) / T + 4.9 * T, (to.z - from.z) / T); } else { const up = clamp(0.42 - pl.camPitch * 0.75, -0.25, 0.8); v.set(-Math.sin(pl.camYaw), up, -Math.cos(pl.camYaw)).normalize().multiplyScalar(18); }
    pl.ry = Math.atan2(v.x, v.z); pl.group.rotation.y = pl.ry; swing(pl, { set: 'throw', run: true }); this.ball(pl, v, pl); G.net?.send({ t: 'ny', a: 'snow', v: [v.x, v.y, v.z].map((n) => +n.toFixed(2)) }); return true;
  }
  hand(p) { return V(p.x + Math.sin(p.ry) * 0.35 - Math.cos(p.ry) * 0.25, (p.y || 0) + 1.62, p.z + Math.cos(p.ry) * 0.35 + Math.sin(p.ry) * 0.25); }
  ball(p, v, by) { if (this.balls.length > 22) this.balls.shift(); const o = this.hand(p); this.balls.push({ x: o.x, y: o.y, z: o.z, v, by, t: 4, w: 0.16 }); }
  splat(x, y, z) {
    if (FX.ready) { for (let i = 0; i < 16; i++) FX.smokeL.add({ x, y, z, vx: rand(-1.8, 1.8), vy: rand(0, 2), vz: rand(-1.8, 1.8), size: i < 6 ? rand(0.16, 0.32) : rand(0.05, 0.1), grow: 0.5, c0: [0.95, 0.97, 1, 0.8], c1: [0.95, 0.97, 1, 0], life: rand(0.35, 0.8), drag: 2, ay: -3.5 }); }
    sfx.sound?.('step_grass', { gain: 0.75, rate: 1.2, at: { x, y, z }, range: 35 });
  }
  fly(dt) {
    const w = G.world, all = [G.player, ...G.remotes.values(), ...G.peds]; let n = 0;
    for (let i = this.balls.length; i--;) {
      const b = this.balls[i]; b.t -= dt; if ((b.w -= dt) > 0) continue; /* рука ещё замахивается */ b.v.y -= 9.8 * dt; const x = b.x + b.v.x * dt, y = b.y + b.v.y * dt, z = b.z + b.v.z * dt; let end = b.t <= 0;
      const k = w.col.ray(b.x, b.y, b.z, x, y, z); if (k < 1) { this.splat(b.x + (x - b.x) * k, b.y + (y - b.y) * k, b.z + (z - b.z) * k); end = true; }
      if (!end) for (const p of all) {
        if (p === b.by || p.vehicle || p.car || p.disposed || y < p.y || y > p.y + 1.9 || Math.hypot(p.x - x, p.z - z) > 0.45) continue; this.splat(x, y, z); end = true;
        if (p === G.player) { p.shake = Math.min(1.2, (p.shake || 0) + 0.8); this.wet(); } else if (b.by === G.player) { sfx.punch?.(); if (p.kind !== 'remote' && Math.random() < 0.35) chat.say?.(p.name, p.id, ['Эй!', 'Ах так?!', 'Ну держись!', 'С наступающим!'][Math.random() * 4 | 0], p); } break;
      }
      if (!end) for (const v of G.vehicles) if (v !== b.by.vehicle && y > v.y && y < v.y + v.spec.h && Math.hypot(v.x - x, v.z - z) < v.spec.wid * 0.6 + 0.2) { this.splat(x, y, z); end = true; break; }
      if (end) this.balls.splice(i, 1); else { b.x = x; b.y = y; b.z = z; }
    }
    for (const b of this.balls) if (b.w <= 0) this.snow.setMatrixAt(n++, M.makeTranslation(b.x, b.y, b.z)); if (n || this.snow.count) { this.snow.count = n; this.snow.instanceMatrix.needsUpdate = true; }
  }
  // снег в лицо: пятна на экране тают
  wet() { const e = el('snow-hit'); for (let i = 0; i < 7; i++) { const s = document.createElement('i'), r = 40 + Math.random() * 90; s.style.cssText = `left:${8 + Math.random() * 84}%;top:${8 + Math.random() * 78}%;width:${r}px;height:${r * (0.7 + Math.random() * 0.5)}px;border-radius:${40 + Math.random() * 25}% ${35 + Math.random() * 30}% ${45 + Math.random() * 20}% ${35 + Math.random() * 30}%`; e.append(s); } $('game').append(e); setTimeout(() => e.remove(), 1900); }

  // ---------- каждый кадр ----------
  init() {
    FX.init(G.scene); /* обычно его включает первая машина рядом */ this.sky = new Sky(G.scene); this.boxMat = new THREE.MeshStandardMaterial({ color: '#c3142a', roughness: 0.6 }); const inst = (geo, o, n) => { const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial(o), n); m.count = 0; m.frustumCulled = false; m.castShadow = true; G.scene.add(m); return m; };
    const [box, bow] = giftGeo(); this.box = inst(box, { roughness: 0.42, metalness: 0.05, emissive: '#ffffff', emissiveIntensity: 0 }, MAX); this.bow = inst(bow, { roughness: 0.3, metalness: 0.35 }, MAX); this.snow = inst(new THREE.IcosahedronGeometry(0.075, 1), { color: '#ffffff', roughness: 0.9, emissive: '#8fa3c0', emissiveIntensity: 0.35 }, 24);
    for (const m of [this.box, this.bow]) m.setColorAt(0, PAPER[0]);
  }
  update(dt) {
    if (!G.world?.gta || !isWinter()) { if (this.sky) this.box.visible = this.bow.visible = false; $('btn-snow')?.classList.add('hidden'); return; }
    if (!this.sky) this.init(); const pl = G.player, out = !G.interior && pl.y < 850; this.cool = Math.max(0, this.cool - dt); this.t += dt; this.sky.update(dt); this.fly(dt);
    for (let i = this.boxes.length; i--;) if ((this.boxes[i].t -= dt) <= 0) { G.scene.remove(this.boxes[i].o); this.boxes[i].o.geometry.dispose(); this.boxes.splice(i, 1); }
    this.sparks(dt); if ((this.slow = (this.slow || 0) - dt) <= 0) { this.slow = 0.25; $('btn-snow')?.classList.toggle('hidden', !this.canThrow); this.watch(pl, out); }
    if (isNewYear() && out) { this.song(dt, pl); this.show(dt, pl); } this.gifts(dt, pl, out && isNewYear() && this.has);
  }
  // бенгальские огни в руках
  sparks(dt) {
    for (let i = this.fires.length; i--;) {
      const q = this.fires[i], h = q.p.h?.bones?.RightHand; q.t -= dt; if (q.t <= 0 || q.p.disposed || q.p.vehicle || !h) { G.scene.remove(q.o); q.o.children[0].geometry.dispose(); q.s.material.dispose(); this.fires.splice(i, 1); continue; } h.getWorldPosition(P1); const f = Math.min(1, q.t); q.o.position.copy(P1); q.o.rotation.set(0.5 * Math.cos(q.p.ry || 0), 0, -0.5 * Math.sin(q.p.ry || 0)); q.s.scale.setScalar(rand(0.42, 0.62) * f); q.s.material.rotation = rand(0, 6.28); q.s.material.opacity = f;
      if (!FX.ready || !FX.near(q.p.x, q.p.z, 60)) continue; q.n += dt * 70; P1.y += 0.26; P1.x += Math.sin(q.p.ry || 0) * 0.15; P1.z += Math.cos(q.p.ry || 0) * 0.15;
      while (q.n >= 1) { q.n--; const u = rand(0, 6.28), s = rand(0.6, 2.4); FX.fireL.add({ x: P1.x, y: P1.y, z: P1.z, vx: Math.cos(u) * s, vy: rand(-1.2, 2.4), vz: Math.sin(u) * s, size: rand(0.05, 0.11), c0: [1, 0.93, 0.7, 1], c1: [1, 0.55, 0.15, 0], life: rand(0.16, 0.42), ay: -3, drag: 1.5 }); }
      if (q.p === G.player) sfx.hold?.('sparkler', 'fire', 0.18, { rate: 2.2 });
    }
  }
  tree(p = G.player) { let b = null; for (const q of BIG) if (!b || D(q, p) < D(b, p)) b = q; return b; }
  // мелодия колокольчиков у большой ёлки: чем ближе, тем громче
  song(dt, pl) {
    if ((this.songT -= dt) > 0) return; const b = this.tree(), r = D(b, pl); if (r > 55 || pl.vehicle && r > 30) { this.songT = 1; this.songI = 0; return; }
    const n = SONG[this.songI++]; if (n) { const k = (1 - r / 55) ** 1.5 * 0.055; bellNote(n * 2, { gain: k }); if (this.songI % 4 === 2) bellNote(n / 2, { gain: k * 0.7 }); } this.songT = 0.29; if (this.songI >= SONG.length) { this.songI = 0; this.songT = 14; }
  }
  // салют у больших ёлок каждые десять минут, а в полночь 31 декабря — три минуты подряд
  show(dt, pl) {
    this.showT = Math.max(0, this.showT - dt); const b = this.tree(), now = Date.now(); if (D(b, pl) > 420 || (now % 600000 > 26000 && !this.showT) || (this.shotT = (this.shotT || 0) - dt) > 0) return; this.shotT = 1; if (!this.showT && this.lastShot === Math.floor(now / 1000)) return; this.lastShot = Math.floor(now / 1000);
    this.sky.start(b.x, b.y + 1, b.z, this.lastShot * 7919 + b.h, 1, 0.2, b.h * 2.4);
  }
  // подарки рядом: крутятся, светятся и берутся, если подойти
  gifts(dt, pl, on) {
    this.box.visible = this.bow.visible = !!on; if (!on) return; const key = `${pl.x / 12 | 0}|${pl.z / 12 | 0}|${this.got.size}`; if (key !== this.key) { this.key = key; this.near = this.s.spots.filter((q) => !this.got.has(q[0]) && Math.hypot(q[1] - pl.x, q[3] - pl.z) < SEE).slice(0, MAX); for (const [i, q] of this.near.entries()) { this.box.setColorAt(i, PAPER[q[0] % 5]); this.bow.setColorAt(i, RIBBON[q[0] % 5]); } this.box.count = this.bow.count = this.near.length; this.box.instanceColor.needsUpdate = this.bow.instanceColor.needsUpdate = true; }
    this.wait = Math.max(0, this.wait - dt); this.glow = (this.glow || 0) + dt * 5; const puff = this.glow >= 1; if (puff) this.glow -= 1;
    for (const [i, q] of this.near.entries()) {
      const [id, x, y, z] = q, s = 1.25, up = 0.12 + Math.sin(this.t * 2 + id) * 0.07; Q.setFromAxisAngle(UP, this.t * 0.9 + id); M.compose(P1.set(x, y + up, z), Q, P2.set(s, s, s)); this.box.setMatrixAt(i, M); this.bow.setMatrixAt(i, M); const r = Math.hypot(x - pl.x, z - pl.z);
      if (puff && r < 60 && FX.ready) { const c = LIGHT[(id + (this.t | 0)) % LIGHT.length]; FX.fireL.add({ x: x + rand(-0.4, 0.4), y: y + rand(0.2, 0.8), z: z + rand(-0.4, 0.4), vy: rand(0.5, 1.1), size: rand(0.06, 0.12), c0: [c.r, c.g, c.b, 0.9], c1: [c.r, c.g, c.b, 0], life: rand(0.8, 1.5) }); }
      if (r < TAKE && Math.abs(y - pl.y) < 2.2 && !pl.vehicle && !G.gp.dead && !this.wait) { this.wait = 1.6; G.gp.save(); G.net.sendNow?.(); this.send({ a: 'take', i: id }); }
    }
    this.box.instanceMatrix.needsUpdate = this.bow.instanceMatrix.needsUpdate = true;
  }
  // у большой ёлки — кнопка подарка дня
  watch(pl, out) {
    const b = out && this.has && isNewYear() && !this.s.tree && !pl.vehicle && !G.gp.dead && !this.root ? this.tree() : null, on = !!b && D(b, pl) < b.h * 0.33 + 7; if (on === !!this.btn) return; this.btn?.remove(); this.btn = null;
    if (on) { const c = (this.btn = el('biz-near free', `${svg(I.gift)}<span>Подарок под ёлкой</span><kbd>O</kbd>`, 'button')); c.onclick = (e) => { e.stopPropagation(); sfx.click(); this.takeTree(); }; $('game').append(c); }
  }
  takeTree() { if (!this.has || this.s.tree) return; G.gp.save(); G.net.sendNow?.(); this.send({ a: 'tree' }); }
  // значки на радаре: подарки ближе 90 м и большие ёлки
  marks() { if (!isNewYear() || G.interior || !this.box) return []; const l = this.has ? (this.near || []).map((q) => [q[1], q[3], 0]) : []; for (const b of BIG) l.push([b.x, b.z, 1]); return l; }

  // ---------- окно ----------
  open(tab) { const gp = G.gp; if (!gp || gp.dead || G.duel?.active) return; if (this.root) { this.close(); return; } this.begin('ny', 'НОВЫЙ<i>ГОД</i>', [['gift', 'Подарки', I.gift], ['prize', 'Награды', 'M7 4h10v5a5 5 0 0 1-10 0zM7 5H4c0 4 1.5 5 3.5 5.5M17 5h3c0 4-1.5 5-3.5 5.5M12 14v4M8 20h8']], tab || this.tab); }
  gps(x, z, name) { G.waypoint = { x, z }; notify(`GPS: ${name}`, 'ok'); this.close(); }
  draw(top) {
    if (!this.root) return; const s = this.sec('goods ny', top), note = (t) => s.append(el('bz-note', t, 'p')), pl = G.player; if (!this.has) { note(G.net?.connected ? 'Праздника на этом сервере сейчас нет.' : 'Подарки работают только на сервере.'); return; }
    const S = this.s, left = S.spots.filter((q) => !this.got.has(q[0])).sort((a, b) => Math.hypot(a[1] - pl.x, a[3] - pl.z) - Math.hypot(b[1] - pl.x, b[3] - pl.z)), next = S.goals[S.ms], far = (x, z) => { const r = Math.hypot(x - pl.x, z - pl.z); return r < 1000 ? `${Math.round(r)} м` : `${(r / 1000).toFixed(1).replace('.', ',')} км`; }, p = G.profile;
    if (this.tab === 'gift') {
      note(`Найдено сегодня: ${this.got.size} из ${S.spots.length}. Всего за праздник: ${S.n}. Подарки лежат на улицах трёх городов и каждый день меняют места. Чтобы взять подарок, подойдите к нему пешком.`);
      if (left[0]) s.append(tile(ic(I.gift, '#ff5f6d'), 'Ближайший подарок', `${esc(G.world.zoneName(left[0][1], left[0][3]) || '')}<br>${far(left[0][1], left[0][3])}`, btn('На карте', () => this.gps(left[0][1], left[0][3], 'подарок'))));
      const b = this.tree(); s.append(tile(ic(I.tree, '#3ddc84'), 'Подарок под ёлкой', S.tree ? 'Сегодня вы его уже взяли.<br>Новый появится завтра' : `Раз в день, с каждым днём больше<br>${esc(b.name)}, ${far(b.x, b.z)}`, btn(S.tree ? 'Получен' : 'На карте', () => this.gps(b.x, b.z, b.name), S.tree ? 'ok' : '', S.tree)));
      for (const k of ['salut', 'sparkler']) { const t = ITEMS[k], n = p.inv[k] || 0; s.append(tile(ic(t.d, t.c), t.name, esc(t.desc) + (n ? '' : `<br>В магазине 24/7 за ${fmtMoney(t.price)}`), btn(n ? t.use : 'Нет в инвентаре', () => { this.close(); G.gp.useItem(k); }, '', !n), n ? `У вас: ${n}` : '')); }
      s.append(tile(ic('M12 12m-7 0a7 7 0 1 0 14 0 7 7 0 1 0-14 0M9 9.5h.01M14 8.5h.01M15 13h.01M10.5 14.5h.01', '#dbe9ff'), 'Снежки', 'Без оружия в руках нажмите кнопку со снежинкой или X. Рядом стоящий человек станет целью', btn('Понятно', () => this.close(), 'off')));
    } else { note(next ? `До следующей награды: ${next[0] - S.n}. Всего найдено подарков: ${S.n}.` : `Все награды получены. Найдено подарков: ${S.n}.`); for (const [i, [n, t]] of S.goals.entries()) { const ok = i < S.ms, c = tile(ic(I.gift, ok ? '#6df08a' : '#ff5f6d'), t, `${Math.min(n, S.n)} из ${n} подарков<span class="ny-bar"><i style="width:${Math.min(100, S.n / n * 100)}%"></i></span>`, btn(ok ? 'Получено' : `За ${n} подарков`, () => {}, ok ? 'ok' : 'off', true)); s.append(c); } }
    s.scrollTop = this.keep;
  }
}
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P1 = V(), P2 = V(), UP = V(0, 1, 0), LIGHT = ['#ff4757', '#ffc53d', '#3ddc84', '#4aa8ff', '#ff7ad9'].map(C);
export const holiday = (G.holiday = new Holiday());
addEventListener('keydown', (e) => { if (e.code === 'KeyO' && holiday.btn && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) holiday.takeTree(); });
