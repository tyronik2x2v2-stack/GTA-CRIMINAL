// Подиум: машина, персонаж или вещь крупным планом на тёмном фоне. Пока он открыт, мир не рисуется — кадр даже легче обычного.
// Им пользуются донат и автосалон. Там же снимаются маленькие картинки для карточек.
import * as THREE from '../lib/three.module.min.js';
import { G } from './state.js';
import { loadFleet, loadChar, freeCharacter } from './assets.js';
import { carKey } from './gtafiles.js';
import { makeCar, makeHuman, animateHuman, missingModel, CAR_MODELS } from './models.js';
import { wearThings, newThing, SLOT } from './accessories.js';
import { grabSoon } from './gunpics.js';
import { dressCar } from './cartune.js';

const canvas = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; };
const radial = (g, w, h, stops, r = w / 2) => { const q = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, r); for (const [k, c] of stops) q.addColorStop(k, c); g.fillStyle = q; g.fillRect(0, 0, w, h); };
function lights(scene, warm = 1) {
  const key = new THREE.DirectionalLight('#fff3e2', 2.6 * warm); key.position.set(3, 5, 4); const rim = new THREE.DirectionalLight('#ff5a6a', 1.7); rim.position.set(-4, 2.5, -4); const cold = new THREE.DirectionalLight('#7fb0ff', 1.2); cold.position.set(4.5, 2, -3);
  scene.add(key, rim, cold, new THREE.HemisphereLight('#cfd8ea', '#241a20', 0.9));
}

export class Stage {
  constructor(host) {
    this.host = host; this.yaw = 0.6; this.pitch = 0.16; this.zoom = 1; this.idle = 9; this.t = 0; this.area = null; this.cars = new Set(); this.char = null; this.n = 0;
    const s = this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(30, 1, 0.05, 80);
    s.background = canvas(256, 144, (g, w, h) => { g.fillStyle = '#07060a'; g.fillRect(0, 0, w, h); radial(g, w, h, [[0, 'rgba(96,30,44,.75)'], [0.45, 'rgba(44,18,30,.6)'], [1, 'rgba(8,6,10,0)']], w * 0.55); });
    s.environment = G.scene.environment; s.environmentIntensity = 0.85; lights(s);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(1, 64), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: canvas(512, 512, (g, w, h) => { radial(g, w, h, [[0, 'rgba(120,64,76,.55)'], [0.5, 'rgba(58,30,40,.5)'], [0.8, 'rgba(24,14,20,.35)'], [1, 'rgba(10,8,12,0)']]); g.strokeStyle = 'rgba(255,64,86,.85)'; g.lineWidth = 3; g.beginPath(); g.arc(w / 2, h / 2, w * 0.4, 0, 7); g.stroke(); g.strokeStyle = 'rgba(255,255,255,.12)'; g.lineWidth = 1.5; for (let i = 0; i < 72; i++) { const a = (i / 72) * Math.PI * 2; g.beginPath(); g.moveTo(w / 2 + Math.cos(a) * w * 0.415, h / 2 + Math.sin(a) * w * 0.415); g.lineTo(w / 2 + Math.cos(a) * w * (i % 6 ? 0.43 : 0.45), h / 2 + Math.sin(a) * w * (i % 6 ? 0.43 : 0.45)); g.stroke(); } }) }));
    floor.rotation.x = -Math.PI / 2; this.floor = floor; s.add(floor);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false, map: canvas(128, 128, (g, w, h) => radial(g, w, h, [[0, 'rgba(0,0,0,.85)'], [0.55, 'rgba(0,0,0,.6)'], [1, 'rgba(0,0,0,0)']])) }));
    sh.rotation.x = -Math.PI / 2; sh.position.y = 0.004; this.shadow = sh; s.add(sh); this.spin = new THREE.Group(); s.add(this.spin);
    this.bind(); G.stage = this; G.sharp?.(true);
  }
  // показать: { car, color } | { skin, things } | null; возвращает обещание — модель на месте
  async show(o) {
    const n = ++this.n, k = JSON.stringify([o?.car, o?.skin]);
    if (o?.car) this.cars.add(carKey(o.car)); if (o?.car) await loadFleet(o.car); else if (o?.skin != null) { const m = missingModel(o.skin); if (m) await loadChar(m).catch(() => {}); }
    if (n !== this.n || this.gone) return false;
    const same = k === this.kind; this.clear(); this.kind = k; if (!o) return true;
    if (o.car) {
      this.dress = { tn: o.tn, pl: o.pl }; this.model = dressCar(makeCar(o.car, o.color || CAR_MODELS[o.car].colors?.[0]), this.dress); this.spin.add(this.model.group); const sp = CAR_MODELS[o.car], b = new THREE.Box3().setFromObject(this.model.root || this.model.group);
      this.size = { r: Math.max(sp.len, b.max.z - b.min.z) * 0.5, h: b.max.y - Math.max(0, b.min.y), y: (b.max.y + Math.max(0, b.min.y)) / 2 }; this.shadow.scale.set(sp.wid * 1.45, sp.len * 1.28, 1); if (!same) { this.yaw = 0.62; this.pitch = 0.15; this.zoom = 1; }
    } else {
      this.human = makeHuman(o.skin); this.char = this.human.type; wearThings(this.human, o.things); animateHuman(this.human, 0.016, 0, 0, 'idle'); this.spin.add(this.human.group); const back = o.focus === 'back', head = o.focus === 'head' || o.focus === 'face';
      this.size = head ? { r: 0.2, h: 0.62, y: 1.62 } : back ? { r: 0.45, h: 1.35, y: 1.25 } : { r: 0.42, h: 1.95, y: 0.95 }; this.shadow.scale.set(0.95, 0.95, 1); if (!same || o.turn) { this.yaw = back ? Math.PI - 0.5 : 0.3; this.pitch = 0.06; this.zoom = 1; }
    }
    this.idle = 9; this.floor.scale.setScalar(o.car ? this.size.r * 2.1 : 1.35); return true;
  }
  recolor(color) { if (this.model) { const s = JSON.parse(this.kind)[0], b = this.model.group; this.spin.remove(b); this.model = dressCar(makeCar(s, color), this.dress); this.spin.add(this.model.group); } }
  clear() { if (this.human) freeCharacter(this.human); this.spin.clear(); this.human = null; this.model = null; this.char = null; }
  // область экрана, где стоит подиум: остальное занимают панели
  setArea(el) { this.areaEl = el; }
  render(dt) {
    const r = G.renderer, W = innerWidth, H = innerHeight, a = this.areaEl?.getBoundingClientRect(), z = this.size || { r: 1, h: 1, y: 0.5 }, c = this.cam;
    this.t += dt; this.idle += dt; if (this.idle > 2.5 && !this.still) this.yaw += dt * 0.35; if (this.human) animateHuman(this.human, dt, this.t, 0, 'idle');
    const ax = a?.width ? a.left + a.width / 2 : W / 2, ay = a?.height ? a.top + a.height / 2 : H / 2, aw = (a?.width || W) / W, ah = (a?.height || H) / H;
    c.aspect = W / H; const f = Math.tan((c.fov * Math.PI) / 360), need = Math.max((z.h * 0.62) / (f * ah), (z.r * 1.08) / (f * c.aspect * aw)), d = need * this.zoom + z.r * 0.35;
    c.setViewOffset(W, H, W / 2 - ax, H / 2 - ay, W, H); const cp = Math.cos(this.pitch); c.position.set(Math.sin(this.yaw) * cp * d, z.y + Math.sin(this.pitch) * d, Math.cos(this.yaw) * cp * d); c.lookAt(0, z.y, 0); if (c.position.y < 0.08) c.position.y = 0.08;
    const was = r.toneMappingExposure; r.toneMappingExposure = 1; r.render(this.scene, c); r.toneMappingExposure = was;
  }
  bind() {
    const P = new Map(); let pinch = 0; const h = this.host, off = (this.off = []), on = (t, f, o) => { h.addEventListener(t, f, o); off.push(() => h.removeEventListener(t, f, o)); };
    on('pointerdown', (e) => { if (!e.target.closest('[data-stage]')) return; P.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
    on('pointermove', (e) => { const p = P.get(e.pointerId); if (!p) return; const dx = e.clientX - p[0], dy = e.clientY - p[1]; p[0] = e.clientX; p[1] = e.clientY; this.idle = 0; if (P.size === 1) { this.yaw -= dx * 0.0085; this.pitch = Math.max(-0.05, Math.min(1.1, this.pitch + dy * 0.006)); return; } const [q, s] = [...P.values()], d = Math.hypot(q[0] - s[0], q[1] - s[1]); if (pinch) this.zoom = Math.max(0.45, Math.min(1.7, this.zoom * (pinch / d))); pinch = d; });
    const up = (e) => { P.delete(e.pointerId); pinch = 0; }; on('pointerup', up); on('pointercancel', up);
    on('wheel', (e) => { if (!e.target.closest('[data-stage]')) return; e.preventDefault(); this.idle = 0; this.zoom = Math.max(0.45, Math.min(1.7, this.zoom * (1 + e.deltaY * 0.001))); }, { passive: false });
  }
  dispose() { this.gone = true; this.n++; this.clear(); this.off.forEach((f) => f()); if (G.stage === this) { G.stage = null; G.sharp?.(false); } this.scene.background.dispose(); for (const m of [this.floor, this.shadow]) { m.material.map.dispose(); m.material.dispose(); m.geometry.dispose(); } }
}

// ---------- картинки карточек: снимаются по одной, чтобы кадры не вставали ----------
const pics = new Map(); let chain = Promise.resolve();
export function picture(o) {
  const k = o.car ? `c:${o.car}:${o.color || ''}` : o.skin != null ? 's:' + o.skin : 'a:' + o.acc;
  if (!pics.has(k)) { const drawn = chain.then(() => (pics.live === false ? null : shot(o))), bad = (e) => { console.warn('[картинка]', k, e.message || e); return null; }, p = drawn.then((q) => q && q.url).catch(bad); /* следующую начинаем, когда эта нарисована: чтения с видеокарты не ждём */ chain = drawn.catch(() => {}).then(() => new Promise((r) => setTimeout(r, 30))); pics.set(k, p); p.then((u) => { if (!u) pics.delete(k); }); }
  return pics.get(k);
}
export const picturesLive = (on) => { pics.live = on; };
async function shot(o) {
  const scene = new THREE.Scene(), W = 256, H = o.car ? 160 : 256, cam = new THREE.PerspectiveCamera(24, W / H, 0.05, 90); scene.environment = G.scene.environment; scene.environmentIntensity = 0.9; lights(scene, 1.15); let done = () => {};
  const from = (yaw, pitch, d, y) => { cam.position.set(Math.sin(yaw) * Math.cos(pitch) * d, y + Math.sin(pitch) * d, Math.cos(yaw) * Math.cos(pitch) * d); cam.lookAt(0, y, 0); };
  if (o.car) { const mine = G.stage; mine?.cars.add(carKey(o.car)); await loadFleet(o.car); const m = makeCar(o.car, o.color || CAR_MODELS[o.car].colors?.[0]), s = CAR_MODELS[o.car]; scene.add(m.group); from(0.72, 0.2, s.len * 1.42 + s.h * 0.5, s.h * 0.46); }
  else if (o.skin != null) { const k = missingModel(o.skin); if (k) await loadChar(k); const h = makeHuman(o.skin); animateHuman(h, 0.016, 0, 0, 'idle'); scene.add(h.group); from(0.35, 0.04, 2.35, 1.42); done = () => freeCharacter(h); }
  else { const t = newThing(o.acc); if (SLOT[o.acc] === 'back') t.rotation.y = Math.PI; scene.add(t); const b = new THREE.Box3().setFromObject(t), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()); t.position.sub(c); from(SLOT[o.acc] === 'face' ? 0.45 : 0.4, SLOT[o.acc] === 'back' ? 0.08 : 0.24, Math.max(s.x, s.y, s.z * 0.8) * 2.75, 0); }
  try { return { url: grabSoon(G.renderer, scene, cam, W, H) }; } finally { done(); }
}
