// Картинки оружия: снимаются один раз с самих моделей игры — для HUD, колеса оружия, магазина и инвентаря.
import * as THREE from '../lib/three.module.min.js';
import { G } from './state.js';
import { weaponModel } from './models.js';

const pics = new Map(), S = 192;
export function gunPic(k) {
  if (pics.has(k)) return pics.get(k);
  const r = G.renderer; if (!r || !k) return null;
  let url = null;
  try { url = shoot(r, weaponModel(k)); } catch (e) { console.warn('[картинка оружия]', k, e); }
  pics.set(k, url); return url;
}
function shoot(r, o) {
  if (!o.children.length) return null;
  const scene = new THREE.Scene(), tilt = new THREE.Group(), box = new THREE.Box3(), c = new THREE.Vector3(), s = new THREE.Vector3();
  tilt.add(o); scene.add(tilt);
  const fit = () => { scene.updateMatrixWorld(true); box.setFromObject(tilt, true); box.getCenter(c); box.getSize(s); };
  fit(); const long = Math.max(s.z, s.y) / Math.max(0.01, Math.min(s.z, s.y)); // ствол смотрит вдоль +Z: снимаем сбоку, длинное — под углом
  tilt.rotation.x = -(long > 4 ? 0.72 : long > 2.4 ? 0.6 : long > 1.6 ? 0.42 : 0.2); fit();
  const h = Math.max(s.y, s.z) * 0.53, cam = new THREE.OrthographicCamera(-h, h, h, -h, 0.01, 20);
  cam.position.set(c.x + 5, c.y, c.z); cam.lookAt(c); scene.add(cam);
  const key = new THREE.DirectionalLight('#ffffff', 5); key.position.set(c.x + 3, c.y + 4, c.z + 2); key.target.position.copy(c);
  scene.add(new THREE.HemisphereLight('#ffffff', '#b9c2d4', 5), key, key.target);
  return grab(r, scene, cam, S, S);
}
// снимок сцены в PNG с прозрачным фоном
export function grab(r, scene, cam, W, H) {
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 }), was = r.getRenderTarget(), col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha(), sh = r.shadowMap.autoUpdate, buf = new Uint8Array(W * H * 4);
  try {
    r.shadowMap.autoUpdate = false; r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, cam); r.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  } finally { r.setRenderTarget(was); r.setClearColor(col, al); r.shadowMap.autoUpdate = sh; rt.dispose(); }
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), im = g.createImageData(W, H); let any = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = ((H - 1 - y) * W + x) * 4, b = (y * W + x) * 4, al2 = buf[a + 3] / 255; if (!al2) continue; any++;
    for (let i = 0; i < 3; i++) { const v = Math.min(1, buf[a + i] / 255 / al2); im.data[b + i] = 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); }
    im.data[b + 3] = buf[a + 3];
  }
  if (!any) return null; g.putImageData(im, 0, 0); return cv.toDataURL('image/png');
}
// <img> с оружием; без оружия — кулак
const FIST = '<svg class="ic gunpic"><use href="#i-fist"/></svg>';
export function gunIcon(k) { const u = gunPic(k); if (!u) { const i = document.createElement('i'); i.innerHTML = FIST; return i; } const m = new Image(); m.src = u; m.className = 'gunpic'; m.alt = ''; return m; }
