// Далёкая машина рисуется одним кузовом. У машины GTA десятки деталей: двери, капот, бампера и колёса — это 30–40
// отрисовок. Издалека они закрыты и стоят на месте, поэтому детали с одним материалом склеены вместе: вид тот же,
// отрисовок втрое меньше. Ближе NEAR машина снова собрана из деталей.
import * as THREE from '../lib/three.module.min.js';
import { A } from './assets.js';
import { G } from './state.js';
import { carKey } from './gtafiles.js';

const FAR = 62, NEAR = 54, M = new THREE.Matrix4(), inv = new THREE.Matrix4(), N = new THREE.Matrix3(), p = new THREE.Vector3();
const single = (o) => o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && !Array.isArray(o.material) && o.layers.mask === 1;

// Видимые детали под root в порядке обхода; null — есть то, что склеить нельзя
export function visibleParts(root) {
  const l = []; let bad = false;
  (function go(o) { if (!o.visible || bad) return; if (o.isMesh) { if (!single(o) || !o.geometry.attributes.position?.array || !o.geometry.attributes.normal) { bad = true; return; } l.push(o); } else if (o.isPoints || o.isLine || o.isSprite || o.isLight) { bad = true; return; } for (const c of o.children) go(c); })(root);
  return bad || !l.length ? null : l;
}
// у каждой двери своё стекло, но вид у них один
const kindOf = (m) => (/Glass/i.test(m.name) ? ['glass', m.color.getHex(), m.opacity, m.map?.uuid].join() : m.uuid);

// Склеить детали с одним материалом. at — матрица «мир → место склейки». → [{ i, geo }], i — деталь, чей материал взять
export function mergeParts(list, at) {
  const by = new Map(); list.forEach((o, i) => { const k = kindOf(o.material); by.has(k) ? by.get(k).push(i) : by.set(k, [i]); });
  return [...by.values()].map((ids) => {
    let nv = 0, ni = 0; for (const i of ids) { const g = list[i].geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; }
    const uv = ids.every((i) => list[i].geometry.attributes.uv), P = new Float32Array(nv * 3), Q = new Float32Array(nv * 3), T = uv && new Float32Array(nv * 2), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let v0 = 0, k = 0;
    for (const i of ids) {
      const o = list[i], g = o.geometry, a = g.attributes, n = a.position.count; M.multiplyMatrices(at, o.matrixWorld); N.getNormalMatrix(M); const flip = M.determinant() < 0;
      for (let j = 0; j < n; j++) {
        p.fromBufferAttribute(a.position, j).applyMatrix4(M); p.toArray(P, (v0 + j) * 3); p.fromBufferAttribute(a.normal, j).applyMatrix3(N).normalize(); p.toArray(Q, (v0 + j) * 3);
        if (uv) { T[(v0 + j) * 2] = a.uv.getX(j); T[(v0 + j) * 2 + 1] = a.uv.getY(j); }
      }
      const c = g.index ? g.index.count : n, at3 = (j) => v0 + (g.index ? g.index.getX(j) : j);
      for (let j = 0; j + 2 < c; j += 3) { I[k++] = at3(j); I[k++] = at3(flip ? j + 2 : j + 1); I[k++] = at3(flip ? j + 1 : j + 2); }
      v0 += n;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(Q, 3)); if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(T, 2));
    geo.setIndex(new THREE.BufferAttribute(I, 1)); geo.computeBoundingSphere();
    // копия в оперативной памяти не нужна: склейка живёт в видеопамяти
    for (const b of [...Object.values(geo.attributes), geo.index]) b.onUpload(function () { this.array = null; });
    return { i: ids[0], geo };
  });
}

function build(v) {
  const m = v.m, root = m.root, turned = [...(m.wheels || []).map((o) => [o, 'x', o.rotation.x]), ...(m.front || []).map((o) => [o, 'y', o.rotation.y])], src = A.cars[carKey(v.model)]?.scene;
  const list = src && visibleParts(root); if (!list) return null;
  const sig = list.map((o) => o.geometry.id).join() + '|' + list.map((o) => kindOf(o.material).startsWith('glass')).length + '|' + (v.tn?.h || 0), kept = (src.userData.far ??= new Map());
  if (!kept.has(sig)) {
    for (const [o, k] of turned) o.rotation[k] = 0;
    m.body.updateWorldMatrix(true, false); root.updateWorldMatrix(false, true); kept.set(sig, mergeParts(list, inv.copy(m.body.matrixWorld).invert())); for (const [o, k, a] of turned) o.rotation[k] = a;
  }
  const g = new THREE.Group(); g.name = 'far'; g.visible = false;
  for (const { i, geo } of kept.get(sig)) { const o = list[i], q = new THREE.Mesh(geo, o.material); q.castShadow = o.castShadow; q.receiveShadow = o.receiveShadow; q.renderOrder = o.renderOrder; g.add(q); }
  m.body.add(g); return g;
}
// целая, закрытая, на своих колёсах
const whole = (v) => { const d = v.dmg, o = v.doors; return !v.disposed && !v.m.blank && !d.count && d.state === 'ok' && !d.broken && !d.tires.some((t) => t.st) && !(o && (o[1].userData.open > 0.01 || o[-1].userData.open > 0.01)); };

export function setFar(v, on) {
  const m = v.m; if (!!m.farOn === on) return;
  if (on) { if (m.far === undefined) m.far = build(v); if (!m.far) return; }
  m.farOn = on; m.far.visible = on; m.root.visible = !on;
}
let t = 0;
export function farCars() {
  const now = performance.now(); if (now - t < 250) return; t = now; let made = 0;
  const c = G.camera, zoom = Math.tan(c.fov * Math.PI / 360) / 0.637; // в прицеле далёкое становится близким
  for (const v of G.vehicles) {
    if (v.spec.kind !== 'car') continue;
    const d = Math.hypot(v.x - c.position.x, v.z - c.position.z) * zoom, on = v !== G.player.vehicle && d > (v.m.farOn ? NEAR : FAR) && whole(v);
    if (on && !v.m.farOn && (!v.group.visible || v.m.far === undefined && ++made > 2)) continue; // склейка — не больше двух за раз
    setFar(v, on);
  }
}
