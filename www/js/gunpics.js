// Картинки оружия: снимаются один раз с самих моделей игры — для HUD, колеса оружия, магазина и инвентаря.
import * as THREE from '../lib/three.module.min.js';
import { G } from './state.js';
import { weaponModel } from './models.js';

const pics = new Map(), soon = new Map(), S = 192; let queue = Promise.resolve();
// чтение кадра не останавливает игру, картинка приходит чуть позже. Витрина магазина просит сразу шесть: начинаем их с паузой
// в несколько кадров, но готовности прежней не ждём, иначе последняя пришла бы очень поздно
export const gunPicReady = (k) => pics.has(k);
export function gunPicSoon(k) {
  if (pics.has(k)) return Promise.resolve(pics.get(k));
  if (!soon.has(k)) { const turn = queue; queue = turn.then(() => new Promise((r) => setTimeout(r, 70))); soon.set(k, turn.then(async () => { if (pics.has(k)) { soon.delete(k); return pics.get(k); } let url = null; try { url = await shoot(G.renderer, weaponModel(k), grabSoon); } catch (e) { console.warn('[картинка оружия]', k, e); return gunPic(k); } finally { soon.delete(k); } if (!pics.has(k)) pics.set(k, url); return pics.get(k); })); }
  return soon.get(k);
}
export function gunPic(k) {
  if (pics.has(k)) return pics.get(k);
  const r = G.renderer; if (!r || !k) return null;
  let url = null;
  try { url = shoot(r, weaponModel(k)); } catch (e) { console.warn('[картинка оружия]', k, e); }
  pics.set(k, url); return url;
}
function shoot(r, o, how = grab) {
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
  return how(r, scene, cam, S, S);
}
// снимок сцены в PNG с прозрачным фоном
function draw(r, scene, cam, W, H, read) {
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 }), was = r.getRenderTarget(), col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha(), sh = r.shadowMap.autoUpdate;
  try { r.shadowMap.autoUpdate = false; r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); r.render(scene, cam); return read(rt); }
  finally { r.setRenderTarget(was); r.setClearColor(col, al); r.shadowMap.autoUpdate = sh; }
}
export function grab(r, scene, cam, W, H) {
  const buf = new Uint8Array(W * H * 4); draw(r, scene, cam, W, H, (rt) => { r.readRenderTargetPixels(rt, 0, 0, W, H, buf); rt.dispose(); }); return png(buf, W, H);
}
export async function grabSoon(r, scene, cam, W, H) {
  const buf = new Uint8Array(W * H * 4); await draw(r, scene, cam, W, H, (rt) => {
    const gl = r.getContext(), job = r.readRenderTargetPixelsAsync(rt, 0, 0, W, H, buf); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null); // иначе обычный снимок, сделанный в это время, не прочитается
    return job.finally(() => rt.dispose());
  }); return png(buf, W, H);
}
function png(buf, W, H) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true }), im = g.createImageData(W, H); let any = 0; // холст в обычной памяти: иначе кодирование ждёт всю очередь видеокарты
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const a = ((H - 1 - y) * W + x) * 4, b = (y * W + x) * 4, al2 = buf[a + 3] / 255; if (!al2) continue; any++;
    for (let i = 0; i < 3; i++) { const v = Math.min(1, buf[a + i] / 255 / al2); im.data[b + i] = 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055); }
    im.data[b + 3] = buf[a + 3];
  }
  if (!any) return null; g.putImageData(im, 0, 0); return cv.toDataURL('image/png');
}
// <img> с оружием; без оружия — кулак
const FIST = '<svg class="ic gunpic"><use href="#i-fist"/></svg>';
export function gunIcon(k) {
  const fist = () => { const i = document.createElement('i'); i.innerHTML = FIST; return i; }, pic = (u) => { const m = new Image(); m.src = u; m.className = 'gunpic'; m.alt = ''; return m; };
  if (!k) return fist(); if (pics.has(k)) return pics.get(k) ? pic(pics.get(k)) : fist();
  const m = new Image(); m.className = 'gunpic'; m.alt = ''; m.style.visibility = 'hidden'; // место занято, картинка появится на нём
  gunPicSoon(k).then((u) => { if (u) { m.src = u; m.style.visibility = ''; } else m.replaceWith(fist()); }); return m;
}
