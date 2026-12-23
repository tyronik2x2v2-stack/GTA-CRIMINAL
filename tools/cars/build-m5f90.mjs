// Собирает лёгкую игровую модель BMW M5 F90 из файла владельца игры (bmw_f90_m5_mobile_24mb.glb).
// Нужны пакеты: npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// Запуск: node tools/cars/build-m5f90.mjs <исходник.glb> <www/assets/cars/m5f90.glb>
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
const req = createRequire(pathToFileURL(process.cwd() + '/x.js'));
const mod = (n) => import(pathToFileURL(req.resolve(n)).href);
const { NodeIO, Document } = await mod('@gltf-transform/core');
const { ALL_EXTENSIONS, KHRMaterialsClearcoat } = await mod('@gltf-transform/extensions');
const { dequantize } = await mod('@gltf-transform/functions');
const { MeshoptSimplifier } = await mod('meshoptimizer');
const sharp = (await mod('sharp')).default;
const [src, out] = process.argv.slice(2);

// Роль по имени материала исходника. null — деталь не видна в игре (мотор, днище, «размытые» диски).
const SKIP = new Set(['ENGINE', 'Rim_Blurred_0', 'undercarriage_001', 'M_Engine_Max', 'steel_embossed', 'steel_embossed_0', 'sticker_0', 'sticker', 'material_95', 'paiqi', 'speakers__spec__0', 'int_vent', 'steer_stiches', 'stiches', 'redg']);
const WHEEL = { EXT_Tyre: 'Tire', M_Rim_Main_Max_0: 'Rim', M_Rim_Main_Max: 'Rim', Brake_Disk_001: 'Brake', Brake_Disk_rear_001: 'Brake', Brake_Caliper_001: 'Caliper', logo_bmw_m_001: null };
const ROLE = { Carpaint: 'Paint', EXt_GLASS: 'Glass', reartail: 'TailLight', rearligh3: 'TailLens', reargfs: 'TailLight', rearred: 'TailLens', BMW_M5CompetitionReward_2019LightEmissiveA_Material: 'HeadLight', blinkerfront: 'Trim',
  M_CarPaint_Trim_CarbonA_Max: 'Carbon', EXT_CARBON: 'Carbon', blackbumper: 'Plastic', carb: 'Dash', mirror_001: 'Mirror', bmwlogo: 'Badge', frontbadhget: 'Badge2', material: 'Mesh',
  INT_LEATHER2: 'SeatAccent', INT_LEATHER1: 'Interior', INT_metal: 'InteriorMetal', INT_CHRO_001: 'InteriorMetal', INT_DOOR_CHROME: 'InteriorMetal', int_chrome: 'InteriorMetal', EXT_BODY_2: 'Trim', BMW_M5CompetitionReward_2019Base_Material: 'Trim' };
const IN = /^(INT|int_|material_(63|15|89)|h4343|metal_003|2___Default_001|3___Default_002|CHROMEY|Rim_Blurred$|interplastic|BASEBLACK|speakers|darkchrome|shinblack|Merged)/;
// доля оставляемых треугольников
const KEEP = { Paint: 0.62, Glass: 1, Tire: 0.42, Rim: 0.42, Brake: 0.5, Caliper: 0.8, HeadLight: 0.25, TailLens: 0.6, TailLight: 1, Trim: 0.2, Plastic: 0.25, Carbon: 0.25, Mesh: 0.25, Interior: 0.1, Dash: 0.2, SeatAccent: 0.3, InteriorMetal: 0.3, Badge: 1, Badge2: 1, Mirror: 1 };
const LOOK = { // цвет, металл, шероховатость, свечение
  Paint: ['#0f1216', 0.45, 0.25], Glass: ['#0a1117', 0.1, 0.04], Tire: ['#141414', 0, 0.85], Rim: ['#17181a', 0.85, 0.28], Brake: ['#6f7073', 0.8, 0.45], Caliper: ['#c79a2b', 0.2, 0.4], HeadLight: ['#ffffff', 0.35, 0.2, '#fff4de'],
  TailLight: ['#a01010', 0.1, 0.2, '#ff1a10'], TailLens: ['#5c0a08', 0.2, 0.12], Trim: ['#0b0b0c', 0.4, 0.3], Plastic: ['#0c0c0d', 0.05, 0.75], Carbon: ['#16171a', 0.5, 0.3], Mesh: ['#0a0a0b', 0.2, 0.5], Interior: ['#121214', 0.05, 0.8], Dash: ['#1b1c1f', 0.2, 0.5],
  SeatAccent: ['#6d4630', 0, 0.7], InteriorMetal: ['#5a5c60', 0.7, 0.35], Badge: ['#ffffff', 0.2, 0.3], Badge2: ['#ffffff', 0.4, 0.4], Mirror: ['#9aa3ab', 1, 0.05] };

const TEX = { Badge: [256, 256], Badge2: [128, 32], HeadLight: [512, 512] }; // у этих деталей остаётся своя текстура
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const d = await io.read(src);
await d.transform(dequantize());
await MeshoptSimplifier.ready;
const groups = new Map(), tex = {};
for (const n of d.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const M = n.getWorldMatrix(), nm = n.getName();
  for (const q of mesh.listPrimitives()) {
    const m = q.getMaterial(), name = m?.getName() || '';
    if (/ENGINE|Engine|Rim_Blurred_1|paiqi|Chassis|undercarriage|metal_rgh|steel_emb|6738|redg|_099_/.test(nm) || (SKIP.has(name) && !/BLACK/.test(name)) || (m?.getAlphaMode() === 'BLEND' && !ROLE[name])) continue;
    let role = name in WHEEL ? WHEEL[name] : ROLE[name]; if (role === null) continue;
    if (!role) role = IN.test(name) ? 'Interior' : /BLACK|15|1___Default|5___Default|Material_72|carb/i.test(name) ? 'Trim' : 'Plastic';
    const P = q.getAttribute('POSITION'), N = q.getAttribute('NORMAL'), U = q.getAttribute('TEXCOORD_0'), I = q.getIndices()?.getArray();
    const g = (key) => { let x = groups.get(key); if (!x) groups.set(key, x = { p: [], n: [], u: [] }); return x; };
    const keepUv = role in TEX;
    if (keepUv && !tex[role]) tex[role] = await sharp(m.getBaseColorTexture().getImage()).resize(...TEX[role]).png({ palette: true }).toBuffer();
    const cnt = I ? I.length : P.getCount(), v = [], w = [];
    const at = (k) => (I ? I[k] : k);
    for (let i = 0; i < cnt; i += 3) {
      const tri = [];
      for (let k = 0; k < 3; k++) {
        P.getElement(at(i + k), v); N.getElement(at(i + k), w);
        const X = (a, t) => [0, 1, 2].map((r) => M[r] * a[0] + M[4 + r] * a[1] + M[8 + r] * a[2] + (t ? M[12 + r] : 0));
        const pp = X(v, 1), nn = X(w, 0), l = Math.hypot(...nn) || 1;
        // исходник смотрит в +Z и сдвинут на 3 см: ставим по центру, носом в −Z, как остальные машины игры
        tri.push([[-(pp[0] + 0.031), pp[1] - 0.022, -(pp[2] + 0.01)], [-nn[0] / l, nn[1] / l, -nn[2] / l], keepUv ? U.getElement(at(i + k), []) : [0, 0]]);
      }
      const cx = (tri[0][0][0] + tri[1][0][0] + tri[2][0][0]) / 3, cz = (tri[0][0][2] + tri[1][0][2] + tri[2][0][2]) / 3, cy = (tri[0][0][1] + tri[1][0][1] + tri[2][0][1]) / 3;
      let key = role;
      if (name in WHEEL) key = `wheel_${cz < 0 ? 'F' : 'R'}${cx < 0 ? 'L' : 'R'}|${role}`;
      else if (role === 'Paint' && cy > 0.72 && cz < -0.9 && cz > -2.41 && Math.abs(cx) < 0.8 && tri.every((t) => t[1][1] < -0.2)) continue; // изнанка капота
      const o = g(key);
      for (const t of tri) { o.p.push(...t[0]); o.n.push(...t[1]); o.u.push(...t[2]); }
    }
  }
}

const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene('m5f90'), root = doc.createNode('m5f90').setRotation([0, 1, 0, 0]); // в игре нос машины смотрит в +Z
scene.addChild(root); doc.getRoot().setDefaultScene(scene);
const cc = doc.createExtension(KHRMaterialsClearcoat);
const lin = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const mats = {};
const material = (r) => mats[r] ||= (() => {
  const [c, metal, rough, em] = LOOK[r], m = doc.createMaterial(r).setBaseColorFactor([...lin(c), r === 'Glass' ? 0.58 : 1]).setMetallicFactor(metal).setRoughnessFactor(rough);
  if (em) m.setEmissiveFactor(lin(em));
  if (r === 'Glass') m.setAlphaMode('BLEND');
  if (r === 'Mesh') m.setDoubleSided(true);
  if (r === 'Paint') m.setExtension('KHR_materials_clearcoat', cc.createClearcoat().setClearcoatFactor(1).setClearcoatRoughnessFactor(0.06));
  if (tex[r]) { const t = doc.createTexture(r).setImage(tex[r]).setMimeType('image/png'); m.setBaseColorTexture(t); if (em) m.setEmissiveTexture(t); }
  return m;
})();
let total = 0;
function prim(o, role, off = [0, 0, 0]) {
  // одинаковые вершины сшиваются, затем упрощение по форме
  const id = new Map(), p = [], n = [], u = [], idx = [];
  for (let i = 0; i < o.p.length / 3; i++) {
    const a = o.p.slice(i * 3, i * 3 + 3), b = o.n.slice(i * 3, i * 3 + 3), c = o.u.slice(i * 2, i * 2 + 2);
    const k = a.map((x) => Math.round(x * 5000)).join() + '|' + b.map((x) => Math.round(x * 12)).join() + '|' + c.map((x) => Math.round(x * 500)).join();
    let j = id.get(k); if (j === undefined) { id.set(k, j = p.length / 3); p.push(...a); n.push(...b); u.push(...c); }
    idx.push(j);
  }
  let I = new Uint32Array(idx); const P = new Float32Array(p), N = new Float32Array(n), keep = KEEP[role];
  if (keep < 1) { const tgt = Math.floor(I.length * keep / 3) * 3; [I] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, N, 3, role === 'Paint' ? [0.4, 0.4, 0.4] : [0.12, 0.12, 0.12], null, tgt, 0.03, role === 'Paint' ? [] : ['Permissive']); }
  const map = new Map(), pp = [], nn = [], uu = [], ii = [];
  for (const j of I) { let k = map.get(j); if (k === undefined) { map.set(j, k = pp.length / 3); pp.push(p[j * 3] - off[0], p[j * 3 + 1] - off[1], p[j * 3 + 2] - off[2]); nn.push(n[j * 3], n[j * 3 + 1], n[j * 3 + 2]); uu.push(u[j * 2], u[j * 2 + 1]); } ii.push(k); }
  total += ii.length / 3; console.log(role.padEnd(14), o.p.length / 9, '→', ii.length / 3);
  const A = (t, a) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
  const r = doc.createPrimitive().setAttribute('POSITION', A('VEC3', new Float32Array(pp))).setAttribute('NORMAL', A('VEC3', new Float32Array(nn))).setIndices(A('SCALAR', pp.length / 3 < 65536 ? new Uint16Array(ii) : new Uint32Array(ii))).setMaterial(material(role));
  if (tex[role]) r.setAttribute('TEXCOORD_0', A('VEC2', new Float32Array(uu)));
  return r;
}
const INSIDE = new Set(['Interior', 'Dash', 'SeatAccent', 'InteriorMetal']);
const body = doc.createMesh('body'), inside = doc.createMesh('interior');
for (const [k, o] of groups) if (!k.includes('|')) (INSIDE.has(k) ? inside : body).addPrimitive(prim(o, k));
root.addChild(doc.createNode('body').setMesh(body)); root.addChild(doc.createNode('interior').setMesh(inside));
for (const w of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) {
  const t = groups.get(w + '|Tire').p, lo = [9, 9, 9], hi = [-9, -9, -9];
  for (let i = 0; i < t.length; i++) { lo[i % 3] = Math.min(lo[i % 3], t[i]); hi[i % 3] = Math.max(hi[i % 3], t[i]); }
  const c = lo.map((x, i) => (x + hi[i]) / 2), node = doc.createNode(w).setTranslation(c), spin = doc.createMesh(w + '_spin'), fix = doc.createMesh(w + '_cal');
  console.log(w, c.map((x) => +x.toFixed(3)), 'R', ((hi[1] - lo[1]) / 2).toFixed(3));
  for (const r of ['Tire', 'Rim', 'Brake', 'Caliper']) { const o = groups.get(w + '|' + r); if (o) (r === 'Caliper' ? fix : spin).addPrimitive(prim(o, r, c)); }
  node.addChild(doc.createNode(w + '_spin').setMesh(spin)); node.addChild(doc.createNode(w + '_cal').setMesh(fix)); root.addChild(node);
}
// номерной знак сзади
const pa = groups.get('Paint').p; let pz = 0; const Y = 0.775;
for (let i = 0; i < pa.length; i += 3) if (Math.abs(pa[i]) < 0.3 && Math.abs(pa[i + 1] - Y) < 0.07 && pa[i + 2] > pz) pz = pa[i + 2];
const acc = (t, v) => doc.createAccessor().setType(t).setArray(v).setBuffer(buf), hw = 0.26, hh = 0.0565, z = pz + 0.006;
mats.Plate = doc.createMaterial('Plate').setRoughnessFactor(0.6).setMetallicFactor(0);
const plate = doc.createMesh('plate').addPrimitive(doc.createPrimitive().setMaterial(mats.Plate).setAttribute('POSITION', acc('VEC3', new Float32Array([-hw, Y - hh, z, hw, Y - hh, z, hw, Y + hh, z, -hw, Y + hh, z]))).setAttribute('NORMAL', acc('VEC3', new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1])))
  .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]))).setIndices(acc('SCALAR', new Uint16Array([0, 1, 2, 0, 2, 3]))));
root.addChild(doc.createNode('plate').setMesh(plate));
console.log('Всего треугольников', total);
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(out, doc);
