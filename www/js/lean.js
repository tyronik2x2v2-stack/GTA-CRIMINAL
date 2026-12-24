// Лёгкий кадр: меньше лишней работы, картинка та же.
import * as THREE from '../lib/three.module.min.js';

const base = THREE.Object3D.prototype.updateMatrixWorld;
function walk(o, force) {
  // спрятанное не считаем: появится — пересчитается целиком в том же кадре
  if (!o.visible) { if (force) o.matrixWorldNeedsUpdate = true; return; }
  if (o.updateMatrixWorld !== base) { o.updateMatrixWorld(force); return; }
  if (o.matrixAutoUpdate) o.updateMatrix();
  if (o.matrixWorldNeedsUpdate || force) {
    if (o.matrixWorldAutoUpdate) { if (o.parent) o.matrixWorld.multiplyMatrices(o.parent.matrixWorld, o.matrix); else o.matrixWorld.copy(o.matrix); }
    o.matrixWorldNeedsUpdate = false; force = true;
  }
  const c = o.children; for (let i = 0; i < c.length; i++) walk(c[i], force);
}
// У three.js каждый кадр пересчитываются и спрятанные части: битые двери всех машин, далёкие люди, интерьеры
export function leanScene(scene) {
  scene.updateMatrixWorld = function (force) {
    if (this.matrixAutoUpdate) this.updateMatrix();
    if (this.matrixWorldNeedsUpdate || force) { this.matrixWorld.copy(this.matrix); this.matrixWorldNeedsUpdate = false; force = true; }
    const c = this.children; for (let i = 0; i < c.length; i++) walk(c[i], force);
  };
  return scene;
}

// Чёткость под скорость устройства. frame(мс) раз в две секунды решает, менять ли её, и возвращает новую или 0.
// Каждая смена заново выделяет кадр в видеопамяти, поэтому меняем редко и сразу на нужный шаг.
const LOW = 38, HIGH = 55, SPAN = 2000;
export class Sharpness {
  constructor() { this.reset(1); }
  reset(max, floor = 0.55) { this.max = max; this.floor = Math.min(floor, max); this.cur = max; this.top = max; this.t = this.n = 0; this.fell = null; this.rose = 0; this.hold = 0; this.wait = 30; this.clear = 0; }
  frame(ms) {
    if (!(ms > 0) || ms > 1000) { this.t = this.n = 0; return 0; } // вкладка спала
    this.t += ms; this.n++; if (this.t < SPAN) return 0;
    const fps = this.n * 1000 / this.t; this.t = this.n = 0; return this.step(fps);
  }
  step(fps) {
    const was = this.cur, fell = this.fell; let next = was; this.fell = null; if (this.hold > 0) this.hold--; if (this.clear > 0 && !--this.clear) this.top = this.max;
    if (fell && fps < LOW && fps < fell.fps * 1.05) { // стало мыльнее, но не быстрее: дело не в видеокарте — вернуть чёткость
      this.hold = this.wait; this.wait = Math.min(240, this.wait * 2); next = fell.from;
    } else if (fps < LOW) {
      if (!this.hold) { next = Math.max(this.floor, was - (fps < 20 ? 0.24 : fps < 30 ? 0.18 : 0.1)); if (this.rose) { this.top = Math.max(this.floor, next); this.clear = 45; } }
      if (next < was - 0.01) this.fell = { fps, from: was };
    } else if (fps > HIGH) next = Math.min(this.top, was + 0.1);
    this.rose = next > was + 0.01 && fps > HIGH ? 3 : Math.max(0, this.rose - 1);
    if (Math.abs(next - was) <= 0.01) return 0;
    this.cur = next; return next;
  }
}

// Шейдеры собираются заранее и все сразу, в потоках видеодрайвера, пока виден экран загрузки
export async function warmShaders(renderer, scene, camera, target = null, ms = 8000) {
  const t0 = performance.now(), n = renderer.info.programs?.length || 0, was = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target); const ready = renderer.compileAsync(scene, camera); renderer.setRenderTarget(was);
    await Promise.race([ready, new Promise((r) => setTimeout(r, ms))]);
  } catch (e) { renderer.setRenderTarget(was); console.warn('[шейдеры]', e); }
  return { ms: Math.round(performance.now() - t0), made: (renderer.info.programs?.length || 0) - n };
}
