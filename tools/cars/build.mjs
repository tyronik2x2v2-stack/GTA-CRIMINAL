// Собирает игровую модель машины из обычного GLB/glTF: приводит к размеру и осям игры, раскладывает материалы по ролям,
// вырезает двери, капот, багажник и бамперы, делает их битые варианты — как у машин GTA San Andreas (tools/gtasa/build-cars.mjs).
// Пакеты: npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// Запуск из папки с этими пакетами: node build.mjs <имя из list.mjs> <исходник> <куда.glb>
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { CARS } from './list.mjs';
const req = createRequire(pathToFileURL(process.cwd() + '/x.js')), mod = (n) => import(pathToFileURL(req.resolve(n)).href);
const { NodeIO, Document } = await mod('@gltf-transform/core');
const { ALL_EXTENSIONS, KHRMaterialsClearcoat, KHRMeshQuantization } = await mod('@gltf-transform/extensions');
const { dequantize } = await mod('@gltf-transform/functions');
const { MeshoptSimplifier } = await mod('meshoptimizer');
const sharp = (await mod('sharp')).default;
const [id, src, out] = process.argv.slice(2), C = CARS[id];
if (!C) throw new Error('Нет описания машины ' + id);

// ---------- вид материалов по ролям: цвет, металл, шероховатость, свечение ----------
const LOOK = {
  Paint: ['#ffffff', 0.45, 0.25], Glass: ['#0a1117', 0.1, 0.04], Tire: ['#141414', 0, 0.85], Rim: ['#9a9da1', 0.85, 0.3], Brake: ['#6f7073', 0.8, 0.45], Caliper: ['#c79a2b', 0.2, 0.4],
  HeadLight: ['#e8edf2', 0.2, 0.15, '#4a4a42'], TailLight: ['#a01010', 0.1, 0.2, '#ff1a10'], TailLens: ['#5c0a08', 0.2, 0.12], Turn: ['#d9720a', 0.1, 0.25], Trim: ['#0b0b0c', 0.4, 0.3], Plastic: ['#131314', 0.05, 0.7],
  Carbon: ['#16171a', 0.5, 0.3], Mesh: ['#0a0a0b', 0.2, 0.6], Chrome: ['#c8ccd0', 1, 0.16], Interior: ['#1a1a1c', 0, 0.8], Dash: ['#1c1c1e', 0, 0.6], SeatAccent: ['#6d4630', 0, 0.7], InteriorMetal: ['#5a5c60', 0.7, 0.35],
  Badge: ['#ffffff', 0.2, 0.3], Badge2: ['#ffffff', 0.4, 0.4], Mirror: ['#9aa3ab', 1, 0.05], Engine: ['#2c2e31', 0.6, 0.55], Under: ['#0c0c0d', 0, 0.95], Shatter: ['#ffffff', 0.1, 0.3], Plate: ['#ffffff', 0, 0.6], Seam: ['#0a0a0b', 0, 0.8], Skin: ['#ffffff', 0.1, 0.5], Seat: ['#2c2d31', 0, 0.85], Siren: ['#2050c0', 0.1, 0.3, '#1030ff'], SirenR: ['#c02020', 0.1, 0.3, '#ff1010'],
};
const INSIDE = /^(Interior|DoorTrim|Dash|SeatAccent|InteriorMetal|Under|Engine)$/;

// ---------- чтение ----------
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS), d = await io.read(src);
await d.transform(dequantize()); await MeshoptSimplifier.ready;
const T = C.at || {}, [sx, sy, sz] = Array.isArray(T.scale) ? T.scale : [T.scale || 1, T.scale || 1, T.scale || 1], [ox, oy, oz] = T.move || [0, 0, 0];
const turn = ((T.turn || 0) * Math.PI) / 180, tc = Math.cos(turn), ts = Math.sin(turn); // вокруг вертикали: нос машины должен смотреть в −Z
const place = (p) => { const x = p[0] * sx, y = p[1] * sy, z = p[2] * sz; return [x * tc + z * ts + ox, y + oy, -x * ts + z * tc + oz]; };
const spinN = (n) => { const x = n[0] / sx, y = n[1] / sy, z = n[2] / sz, l = Math.hypot(x, y, z) || 1; return [(x * tc + z * ts) / l, y / l, (-x * ts + z * tc) / l]; };
// картинка исходника как сетка цветов: px(u, v) → [r, g, b], many(t) → цвета по всему треугольнику
async function pixels(tex) {
  const { data, info } = await sharp(tex.getImage()).removeAlpha().raw().toBuffer({ resolveWithObject: true }), px = (u, v) => { const x = Math.min(info.width - 1, Math.floor((u - Math.floor(u)) * info.width)), y = Math.min(info.height - 1, Math.floor((v - Math.floor(v)) * info.height)), i = (y * info.width + x) * info.channels; return [data[i], data[i + 1], data[i + 2]]; };
  return { px, many: (t) => { const o = []; for (const [a, b] of [[0.33, 0.33], [0.6, 0.2], [0.2, 0.6], [0.2, 0.2], [0.45, 0.45], [0.45, 0.1], [0.1, 0.45], [0.75, 0.12], [0.12, 0.75]]) o.push(px(...[0, 1].map((k) => t[0].u[k] * (1 - a - b) + t[1].u[k] * a + t[2].u[k] * b))); return o; } };
}
const texOf = (re) => d.getRoot().listMaterials().find((m) => re.test(m.getName()))?.getBaseColorTexture();
if (C.prep) await C.prep({ d, pixels, texOf, sharp });
const images = new Map(); // роль → картинка
const groups = new Map(), group = (k) => { let g = groups.get(k); if (!g) groups.set(k, g = []); return g; };
const flip = sx * sy * sz < 0;
for (const n of d.getRoot().listNodes()) {
  const mesh = n.getMesh(); if (!mesh) continue;
  const M = n.getWorldMatrix(), up = []; for (let q = n; q && q.getName; q = q.getParentNode?.()) up.push(q.getName());
  const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
  for (const q of mesh.listPrimitives()) {
    if (q.getMode() !== 4) continue;
    const m = q.getMaterial(), name = m?.getName() || '', P = q.getAttribute('POSITION'), N = q.getAttribute('NORMAL'), U = q.getAttribute('TEXCOORD_0'), I = q.getIndices()?.getArray();
    const rows = [];
    const cnt = I ? I.length : P.getCount(), at = (k) => (I ? I[k] : k), v = [], w = [], rev = (det < 0) !== flip;
    for (let i = 0; i < cnt; i += 3) {
      const t = [];
      for (let k = 0; k < 3; k++) {
        P.getElement(at(i + k), v); if (N) N.getElement(at(i + k), w);
        const X = (a, o) => [0, 1, 2].map((r) => M[r] * a[0] + M[4 + r] * a[1] + M[8 + r] * a[2] + (o ? M[12 + r] : 0));
        const p = place(X(v, 1)); let nn = [0, 0, 0];
        if (N) { const [a, b, c, e, f, g, h, l, o] = [M[0], M[4], M[8], M[1], M[5], M[9], M[2], M[6], M[10]]; nn = spinN([(f * o - g * l) * w[0] + (g * h - e * o) * w[1] + (e * l - f * h) * w[2], (c * l - b * o) * w[0] + (a * o - c * h) * w[1] + (b * h - a * l) * w[2], (b * g - c * f) * w[0] + (c * e - a * g) * w[1] + (a * f - b * e) * w[2]].map((x) => x * Math.sign(det || 1))); }
        t.push({ p, n: nn, u: U ? U.getElement(at(i + k), []) : [0, 0] });
      }
      if (rev) [t[1], t[2]] = [t[2], t[1]];
      if (!N) { const f = face(t); for (const k of t) k.n = f; }
      rows.push(t);
    }
    const comp = C.comps ? pieces(rows) : null; // границы связного куска, которому принадлежит треугольник
    for (const t of rows) {
      const c = mid(t), key = C.role(name, c, { node: up.join('/'), n: face(t), t, uv: t[0].u, mat: m, b: comp?.get(t) });
      if (!key) continue;
      const role = typeof key === 'string' ? key : key.role; let g = role;
      const wh = typeof key === 'object' && key.wheel || (C.wheelNodes && C.wheelNodes(up, c)); if (wh) g = `${wh}|${role}`; else if (key.part) g = `@${key.part}|${role}`;
      group(g).push(t);
      if (C.keepTex?.[role] && !images.has(role)) images.set(role, { m, ...C.keepTex[role] });
    }
  }
}
function face(t) { const [a, b, c] = t.map((x) => x.p), u = [0, 1, 2].map((i) => b[i] - a[i]), v = [0, 1, 2].map((i) => c[i] - a[i]), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; return n.map((x) => x / l); }
function pieces(tris) {
  const id = new Map(), par = [], find = (a) => { while (par[a] !== a) a = par[a] = par[par[a]]; return a; }, K = tris.map((t) => t.map((q) => { const k = q.p.map((x) => Math.round(x * 2000)).join(); let j = id.get(k); if (j === undefined) { id.set(k, (j = par.length)); par.push(j); } return j; }));
  for (const [a, b, c] of K) { par[find(a)] = find(b); par[find(c)] = find(b); }
  const B = new Map(), o = new Map(); tris.forEach((t, i) => { const r = find(K[i][0]); let b = B.get(r); if (!b) B.set(r, (b = Object.assign([[1e9, -1e9], [1e9, -1e9], [1e9, -1e9]], { n: 0 }))); b.n++; for (const q of t) for (let k = 0; k < 3; k++) { b[k][0] = Math.min(b[k][0], q.p[k]); b[k][1] = Math.max(b[k][1], q.p[k]); } o.set(t, b); }); return o;
}
function mid(t) { return [0, 1, 2].map((i) => (t[0].p[i] + t[1].p[i] + t[2].p[i]) / 3); }
C.after?.({ groups, group, face, mid });

// ---------- упрощение ----------
function simplify(tris, keep, k = 0.12, err = 0.02) {
  if (!(keep < 1) || tris.length < 40) return tris;
  const ids = new Map(), V = [], idx = [];
  for (const t of tris) for (const q of t) { const key = q.p.map((x) => Math.round(x * 5000)).join() + '|' + q.n.map((x) => Math.round(x * 12)).join() + '|' + q.u.map((x) => Math.round(x * 500)).join(); let j = ids.get(key); if (j === undefined) { ids.set(key, j = V.length); V.push(q); } idx.push(j); }
  const P = new Float32Array(V.flatMap((q) => q.p)), A = new Float32Array(V.flatMap((q) => [...q.n, ...q.u]));
  const [I] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(idx), P, 3, A, 5, [k, k, k, 0.5, 0.5], null, Math.floor((idx.length * keep) / 3) * 3, err, ['LockBorder'].slice(0, C.lock ? 1 : 0));
  const o = []; for (let i = 0; i < I.length; i += 3) o.push([V[I[i]], V[I[i + 1]], V[I[i + 2]]]); return o;
}
for (const [k, l] of groups) { const r = k.split('|').pop(), s = simplify(l, C.keep?.[r] ?? 1, r === 'Paint' ? 0.35 : 0.12, C.err?.[r] ?? 0.02); if (s !== l) console.log(k.padEnd(20), l.length, '→', s.length); groups.set(k, s); }

// ---------- вырезание ----------
const lerp = (a, b, k) => ({ p: a.p.map((x, i) => x + (b.p[i] - x) * k), n: a.n.map((x, i) => x + (b.n[i] - x) * k), u: a.u.map((x, i) => x + (b.u[i] - x) * k) });
// треугольник по плоскости f(p) ≥ 0 → [внутри, снаружи]
function split(t, f) {
  const s = t.map((q) => f(q.p)), E = 1e-5;
  if (s.every((x) => x >= -E)) return [[t], []]; if (s.every((x) => x <= E)) return [[], [t]];
  const A = [], B = [];
  for (let i = 0; i < 3; i++) { const j = (i + 1) % 3, a = t[i], b = t[j]; if (s[i] >= -E) A.push(a); if (s[i] <= E) B.push(a); if ((s[i] > E && s[j] < -E) || (s[i] < -E && s[j] > E)) { const m = lerp(a, b, s[i] / (s[i] - s[j])); A.push(m); B.push(m); } }
  const fan = (l) => { const o = []; for (let i = 1; i + 1 < l.length; i++) o.push([l[0], l[i], l[i + 1]]); return o; };
  return [fan(A), fan(B)];
}
const area2 = (l) => l.reduce((s, a, i) => { const b = l[(i + 1) % l.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0);
function ears(poly) { // многоугольник → треугольники против часовой стрелки
  const l = area2(poly) > 0 ? [...poly] : [...poly].reverse(), o = [], cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let guard = 0; l.length > 3 && guard < 500; guard++) for (let i = 0; i < l.length; i++) {
    const a = l[(i + l.length - 1) % l.length], b = l[i], c = l[(i + 1) % l.length]; if (cr(a, b, c) <= 1e-9) continue;
    if (l.some((p) => p !== a && p !== b && p !== c && cr(a, b, p) > 0 && cr(b, c, p) > 0 && cr(c, a, p) > 0)) continue;
    o.push([a, b, c]); l.splice(i, 1); break;
  }
  o.push(l); return o;
}
const inPoly = (poly, u, v) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [a, b] = poly[i], [e, f] = poly[j]; if (b > v !== f > v && u < ((e - a) * (v - b)) / (f - b) + a) c = !c; } return c; };
const AX = { x: [2, 1], y: [0, 2], z: [0, 1] };
// вырезать из набора треугольников область: многоугольник в проекции вдоль оси и пределы по самой оси
function cut(tris, R, role) {
  const [iu, iv] = AX[R.ax], ia = { x: 0, y: 1, z: 2 }[R.ax], pcs = (R.pcs ||= ears(R.poly)), IN = [], OUT = [];
  const lim = R.lim?.(role) || [R.lo ?? -1e9, R.hi ?? 1e9], bb = (R.bb ||= [0, 1].map((k) => [Math.min(...R.poly.map((p) => p[k])), Math.max(...R.poly.map((p) => p[k]))]));
  for (const t of tris) {
    const c = mid(t), uv = t.map((q) => [q.p[iu], q.p[iv]]);
    const off = [0, 1].some((k) => uv.every((p) => p[k] <= bb[k][0]) || uv.every((p) => p[k] >= bb[k][1]));
    if (off || (!R.slice && (c[ia] < lim[0] || c[ia] > lim[1])) || (R.skip && R.skip(role, c, face(t)))) { OUT.push(t); continue; }
    let work = [t]; const gone = [];
    if (R.slice) for (const f of [(p) => p[ia] - lim[0], (p) => lim[1] - p[ia]]) { const nx = []; for (const w of work) { const [a, b] = split(w, f); nx.push(...a); gone.push(...b); } work = nx; }
    for (const pc of pcs) {
      let rest = [];
      for (const w0 of work) {
        let w = [w0]; const o = [];
        for (let i = 0; i < 3 && w.length; i++) { const a = pc[i], b = pc[(i + 1) % 3], f = (p) => (b[0] - a[0]) * (p[iv] - a[1]) - (b[1] - a[1]) * (p[iu] - a[0]), nx = []; for (const x of w) { const [q, r] = split(x, f); nx.push(...q); o.push(...r); } w = nx; }
        if (w.length) { IN.push(...w); rest.push(...o); } else rest.push(w0); // треугольник вне куска не дробится
      }
      work = rest;
    }
    OUT.push(...gone, ...work);
  }
  const big = (t) => { const [a, b, c] = t.map((q) => q.p), u = a.map((x, i) => b[i] - x), v = a.map((x, i) => c[i] - x); return Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) > 2e-7; };
  return [IN.filter(big), OUT.filter(big)];
}
// детали: имя → роль → треугольники
const parts = {}, body = new Map([...groups].filter(([k]) => !k.includes('|')));
for (const [k, l] of groups) if (k[0] === '@') { const [p, r] = k.slice(1).split('|'); ((parts[p] ||= {})[r] ||= []).push(...l); }
const add = (r, l) => { (body.get(r) || body.set(r, []).get(r)).push(...l); };
// стёкла и фары, которые в исходнике нарисованы прямо на кузове: область → своя роль; sym — ещё и с другого борта
for (const R of C.pre || []) for (const s of R.sym ? [-1, 1] : [1]) for (const from of R.from || ['Paint']) {
  const Q = R.ax === 'x' ? { ...R, lo: s < 0 ? -9 : R.out ?? 0.3, hi: s < 0 ? -(R.out ?? 0.3) : 9 } : { ...R, poly: s < 0 ? R.poly.map(([a, b]) => [-a, b]) : R.poly }; if (!body.get(from)) continue;
  const [a, b] = cut(body.get(from), { ...Q, pcs: undefined, bb: undefined }, from); body.set(from, b); add(R.to, a); if (C.keepTex?.[R.to] && images.has(from) && !images.has(R.to)) images.set(R.to, { m: images.get(from).m, ...C.keepTex[R.to] });
}
// тёмные швы по контурам дверей, капота и бамперов, если в исходнике их нет
for (const k of C.seams || []) for (const Q of [C.cut[k]].flat().slice(0, 1)) for (const s of /^door/.test(k) ? [-1, 1] : [1]) Q.poly.forEach((a, i) => {
  const b = Q.poly[(i + 1) % Q.poly.length], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 0.01 || Q.open?.includes(i)) return; const w = (C.seamW || 0.008) / 2, u = [(b[0] - a[0]) / l * w, (b[1] - a[1]) / l * w], n = [-u[1], u[0]];
  const poly = [[a[0] - u[0] + n[0], a[1] - u[1] + n[1]], [b[0] + u[0] + n[0], b[1] + u[1] + n[1]], [b[0] + u[0] - n[0], b[1] + u[1] - n[1]], [a[0] - u[0] - n[0], a[1] - u[1] - n[1]]], ax = Q.ax || 'x', m = Q.outer ?? 0.4;
  const [x, y] = cut(body.get('Paint') || [], { ax, poly, slice: Q.slice, lo: /^door/.test(k) ? (s < 0 ? -9 : m) : Q.lo, hi: /^door/.test(k) ? (s < 0 ? -m : 9) : Q.hi }, 'Paint'); if (x.length) { body.set('Paint', y); add('Seam', x); }
});
const list = [];
for (const [key, R] of Object.entries(C.cut || {})) {
  if (/^door/.test(key)) { // двери зеркальны: слева x < 0; вторая область — зеркало заднего вида
    const f = key === 'door' ? ['door_L', 'door_R'] : ['door_RL', 'door_RR'];
    for (const Q of Array.isArray(R) ? R : [R]) f.forEach((k, i) => list.push([k, { ...Q, ax: Q.ax || 'x', lim: (r) => { const m = INSIDE.test(r) ? (Q.inner ?? 0.62) : (Q.outer ?? 0.4); return i ? [m, 9] : [-9, -m]; } }]));
  } else for (const q of Array.isArray(R) ? R : [R]) list.push([key, q]);
}
for (const [key, R] of list) for (const [role, tris] of [...body]) {
  if (R.not?.includes(role) || (R.only && !R.only.includes(role))) continue;
  const [a, b] = cut(tris, { ...R, pcs: undefined }, role); if (!a.length) continue;
  body.set(role, b); const P = (parts[key] ||= {}); (P[role] ||= []).push(...a);
}
// фары и фонари — отдельные детали по углам
const lamps = {};
for (const role of ['HeadLight', 'TailLight']) for (const t of body.get(role) || []) { const c = mid(t), k = `lamp_${c[2] < 0 ? 'F' : 'R'}${c[0] < 0 ? 'L' : 'R'}`; ((lamps[k] ||= {})[role] ||= []).push(t); }

// изнанка капота, багажника и дверей без обивки
const back = (tris, sh) => tris.map((t) => { const s = t.map((q) => ({ p: q.p.map((x, i) => x + sh[i]), n: q.n.map((x) => -x), u: q.u })); return [s[0], s[2], s[1]]; });
for (const [k, P] of Object.entries(parts)) {
  const R = C.cut?.[k.replace(/^door_[LR]$/, 'door').replace(/^door_R[LR]$/, 'door2')], o = Array.isArray(R) ? R[0] : R; if (o?.back === false) continue;
  const sh = /^door/.test(k) ? [/L$/.test(k) ? 0.045 : -0.045, 0, 0] : k === 'hood' ? [0, -0.03, 0] : k === 'trunk' ? [0, -0.02, -0.03] : null; if (!sh) continue;
  if (/^door/.test(k) && (P.Interior || P.DoorTrim)?.length > 20) continue; // обивка есть
  (P[/^door/.test(k) ? 'Interior' : 'Under'] ||= []).push(...back(['Paint', 'Plastic', ...(C.skins || [])].flatMap((r) => P[r] || []), sh));
}
// ---------- битые варианты ----------
const seed = (x) => { const s = Math.sin(x * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y, z) => { const f = Math.floor, w = (t) => t * t * (3 - 2 * t), X = f(x), Y = f(y), Z = f(z), a = w(x - X), b = w(y - Y), c = w(z - Z); let s = 0; for (let i = 0; i < 8; i++) { const I = i & 1, J = (i >> 1) & 1, K = i >> 2; s += seed((X + I) * 13.7 + (Y + J) * 57.3 + (Z + K) * 113.9) * (I ? a : 1 - a) * (J ? b : 1 - b) * (K ? c : 1 - c); } return s * 2 - 1; };
function subdivide(tris, max) {
  let work = tris; const done = [];
  for (let g = 0; g < 6 && work.length; g++) { const nx = []; for (const t of work) { const L = [0, 1, 2].map((i) => Math.hypot(...t[i].p.map((x, k) => x - t[(i + 1) % 3].p[k]))), m = Math.max(...L); if (m <= max) { done.push(t); continue; } const i = L.indexOf(m), a = t[i], b = t[(i + 1) % 3], c = t[(i + 2) % 3], q = lerp(a, b, 0.5); nx.push([a, q, c], [q, b, c]); } work = nx; }
  return done.concat(work);
}
function dent(P, key) {
  const sd = [...key].reduce((s, c) => s * 31 + c.charCodeAt(0), 7) % 97, o = {}, bx = bounds(Object.values(P).flat());
  const door = /^door/.test(key), bump = /^bump/.test(key), amp = bump ? 0.07 : door ? 0.06 : 0.07, sgn = /_L$|_RL$/.test(key) ? 1 : -1;
  const move = (p) => {
    const e = noise(p[0] * 2.3 + sd, p[1] * 2.9 + sd, p[2] * 2.3), f = noise(p[0] * 7 + sd, p[1] * 7, p[2] * 7 + sd), k = (Math.max(0, e + 0.35) * 1.1 + f * 0.28) * amp;
    if (door) return [p[0] + sgn * k, p[1], p[2]];
    if (key === 'hood') { const z = (p[2] - bx[2][0]) / (bx[2][1] - bx[2][0]); return [p[0], p[1] + Math.sin(z * Math.PI) * 0.09 + f * 0.02 - Math.max(0, e) * 0.03, p[2] + (1 - z) * 0.05]; }
    if (key === 'trunk') return [p[0], p[1] + k * 0.6, p[2] - Math.max(0, e + 0.2) * 0.06];
    const s = key === 'bump_F' ? 1 : -1; return [p[0], p[1] - Math.abs(e) * 0.05 * Math.abs(p[0]), p[2] + s * k];
  };
  for (const [r, l] of Object.entries(P)) {
    const role = r === 'Glass' ? 'Shatter' : r, g = subdivide(simplify(l, r === 'Glass' ? 1 : C.dam ?? 1, r === 'Paint' ? 0.3 : 0.1, 0.05), r === 'Paint' ? 0.2 : r === 'Glass' ? 9 : 0.35), h = 0.004;
    o[role] = g.map((t) => t.map((q) => {
      if (r === 'Glass') return { ...q, u: [q.p[2] * 1.6 + q.p[0], q.p[1] * 1.6] };
      const p = move(q.p), n = q.n, a = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u = [a[1] * n[2] - a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1] - a[1] * n[0]], ul = Math.hypot(...u) || 1; for (let i = 0; i < 3; i++) u[i] /= ul;
      const v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]], A = move(q.p.map((x, i) => x + u[i] * h)), B = move(q.p.map((x, i) => x + v[i] * h)), du = A.map((x, i) => x - p[i]), dv = B.map((x, i) => x - p[i]);
      let m = [du[1] * dv[2] - du[2] * dv[1], du[2] * dv[0] - du[0] * dv[2], du[0] * dv[1] - du[1] * dv[0]]; const l2 = Math.hypot(...m) || 1; m = m.map((x) => x / l2); if (m[0] * n[0] + m[1] * n[1] + m[2] * n[2] < 0) m = m.map((x) => -x);
      return { p, n: m, u: q.u };
    }));
  }
  return o;
}
// ---------- простые внутренности ----------
const box = (role, [x0, x1], [y0, y1], [z0, z1], inward = false, skip = '') => {
  const v = (x, y, z) => [x, y, z], F = { l: [v(x0, y0, z0), v(x0, y0, z1), v(x0, y1, z1), v(x0, y1, z0)], r: [v(x1, y0, z1), v(x1, y0, z0), v(x1, y1, z0), v(x1, y1, z1)], b: [v(x0, y0, z0), v(x1, y0, z0), v(x1, y0, z1), v(x0, y0, z1)], t: [v(x0, y1, z1), v(x1, y1, z1), v(x1, y1, z0), v(x0, y1, z0)], f: [v(x1, y0, z0), v(x0, y0, z0), v(x0, y1, z0), v(x1, y1, z0)], k: [v(x0, y0, z1), v(x1, y0, z1), v(x1, y1, z1), v(x0, y1, z1)] };
  for (const [k, q] of Object.entries(F)) { if (skip.includes(k)) continue; let t = [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]; if (inward) t = t.map((a) => [a[0], a[2], a[1]]); for (const a of t) { const n = face(a.map((p) => ({ p }))); body.has(role) || body.set(role, []); body.get(role).push(a.map((p) => ({ p, n, u: [0, 0] }))); } }
};
// салон из простых форм: пол, перегородки, торпедо, руль, кресла и обшивка изнутри — для моделей, где его нет
const block = (role, X, Y, Z, f = (p) => p) => { const l = body.get(role)?.length || 0; box(role, X, Y, Z); for (const t of body.get(role).slice(l)) { for (const q of t) q.p = f(q.p); const n = face(t); for (const q of t) q.n = n; } };
if (C.cabin) {
  const q = C.cabin, x = q.x, y = q.y, [z0, z1] = q.z, sx = q.sx || 0.36, seat = q.seat || 'Interior';
  if (q.line !== false) for (const r of ['Paint', ...(C.skins || [])]) { const l = (body.get(r) || []).filter((t) => { const c = mid(t); return c[2] > z0 - 0.05 && c[2] < z1 + 0.1 && c[1] > y + 0.1 && Math.abs(c[0]) < x + 0.2; }); if (l.length) (body.get('Interior') || body.set('Interior', []).get('Interior')).push(...l.map((t) => { const s = t.map((v) => ({ p: v.p.map((a, i) => a - v.n[i] * 0.02), n: v.n.map((a) => -a), u: v.u })); return [s[0], s[2], s[1]]; })); }
  block('Under', [-x, x], [y, y + 0.03], [z0, z1]); block('Interior', [-x, x], [y, q.belt - 0.04], [z0 - 0.05, z0]); block('Interior', [-x, x], [y, q.belt - 0.02], [z1, z1 + 0.05]);
  block('Dash', [-x, x], [q.belt - 0.26, q.belt - 0.03], [z0, z0 + (q.dash || 0.3)], (p) => [p[0], p[1] - (p[2] > z0 + 0.1 ? 0.05 : 0), p[2]]);
  const sit = (X, Z, w) => { const h = q.sitY ?? 0.2; block(seat, [X - w / 2, X + w / 2], [y + h - 0.1, y + h + 0.08], [Z - 0.28, Z + 0.24]); block(seat, [X - w / 2, X + w / 2], [y + h + 0.02, y + h + (q.back || 0.6)], [Z + 0.2, Z + 0.32], (p) => [p[0], p[1], p[2] + (p[1] - y - h) * 0.22]); };
  for (const Z of q.rows || []) { sit(-sx, Z, 0.5); sit(sx, Z, 0.5); } for (const Z of q.bench || []) sit(0, Z, x * 1.75);
  const wx = -sx, wy = q.belt - 0.06 + (q.wheelUp || 0), wz = z0 + (q.dash || 0.3) + 0.12, R = q.wheelR || 0.19, tl = q.wheelTilt ?? 0.45, ring = (a, r, dz) => [wx + Math.cos(a) * r, wy + Math.sin(a) * r * Math.cos(tl), wz - Math.sin(a) * r * Math.sin(tl) + dz], Wl = body.get('Trim') || body.set('Trim', []).get('Trim'), N = 14;
  const quad = (a, b, c, e) => { for (const t of [[a, b, c], [a, c, e], [a, c, b], [a, e, c]]) { const n = face(t.map((p) => ({ p }))); Wl.push(t.map((p) => ({ p, n, u: [0, 0] }))); } };
  for (let i = 0; i < N; i++) { const a = (i / N) * Math.PI * 2, b = ((i + 1) / N) * Math.PI * 2; quad(ring(a, R, 0), ring(b, R, 0), ring(b, R - 0.025, 0), ring(a, R - 0.025, 0)); } quad(ring(0.15, R, 0), ring(Math.PI - 0.15, R, 0), ring(Math.PI + 0.15, R, 0), ring(-0.15, R, 0));
}
C.inside?.({ box, block, body, group });
if (C.floor) box('Under', [-C.floor.x, C.floor.x], [C.floor.y, C.floor.y + 0.03], C.floor.z);
if (C.bay) { const b = C.bay; box('Under', [-b.x, b.x], [b.y, b.top], b.z, true, 't'); box('Engine', [-b.x * 0.55, b.x * 0.55], [b.y, b.y + (b.top - b.y) * 0.72], [b.z[0] + 0.28, b.z[1] - 0.1], false, 'b'); }
if (C.hold) { const b = C.hold; box('Under', [-b.x, b.x], [b.y, b.top], b.z, true, 't'); }

// ---------- запись ----------
const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(id), root = doc.createNode(id).setRotation([0, 1, 0, 0]); // в игре нос машины смотрит в +Z
scene.addChild(root); doc.getRoot().setDefaultScene(scene); doc.getRoot().getAsset().copyright = C.credit || ''; doc.createExtension(KHRMeshQuantization).setRequired(true);
const cc = doc.createExtension(KHRMaterialsClearcoat), lin = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const mats = {}, texs = {};
for (const [r, i] of images) {
  const one = async (t, s = i.size, q = i.q || 80) => { if (!t) return null; let x = sharp(t.getImage()).resize(...(Array.isArray(s) ? s : [s, s]), { fit: 'fill' }); if (i.fix) x = await i.fix(x, sharp); const { hasAlpha } = await x.metadata(); return hasAlpha && i.alpha ? { b: await x.png({ palette: true, quality: 90 }).toBuffer(), t: 'image/png' } : { b: await x.flatten({ background: i.bg || '#000' }).jpeg({ quality: q, mozjpeg: true }).toBuffer(), t: 'image/jpeg' }; };
  texs[r] = { map: i.map === false ? null : await one(i.from ? i.from(d) : i.m.getBaseColorTexture()), nrm: i.normal ? await one(i.m.getNormalTexture(), i.nsize || i.size, 82) : null };
}
const material = (r) => (mats[r] ||= (() => {
  const [c, metal, rough, em] = { ...LOOK, ...C.look }[r] || LOOK.Plastic, m = doc.createMaterial(r).setBaseColorFactor([...lin(c), r === 'Glass' ? 0.58 : 1]).setMetallicFactor(metal).setRoughnessFactor(rough);
  if (em) m.setEmissiveFactor(lin(em)); if (r === 'Glass') m.setAlphaMode('BLEND'); if (r === 'Mesh' || C.twoSided?.includes(r)) m.setDoubleSided(true);
  if (r === 'Shatter') m.setAlphaMode('BLEND').setExtras({ gt: 'vehicleshatter128' }).setDoubleSided(true);
  if (r === 'Paint') m.setExtension('KHR_materials_clearcoat', cc.createClearcoat().setClearcoatFactor(C.matt ? 0 : 1).setClearcoatRoughnessFactor(0.06));
  const t = texs[r];
  if (t?.map) { const x = Object.values(texs).find((q) => q.x && q.map.b.equals(t.map.b))?.x || (t.x = doc.createTexture(id + '_' + r).setImage(t.map.b).setMimeType(t.map.t)); m.setBaseColorTexture(x); if (em && images.get(r).glow !== false) m.setEmissiveTexture(x); }
  if (t?.nrm) m.setNormalTexture(doc.createTexture(id + '_' + r + '_n').setImage(t.nrm.b).setMimeType(t.nrm.t));
  return m;
})());
let total = 0;
const acc = (t, a, n = false) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf).setNormalized(n);
function verts(tris, off, uv) {
  const ids = new Map(), p = [], n = [], u = [], idx = []; let wide = false;
  for (const t of tris) for (const q of t) {
    const l = Math.hypot(...q.n) || 1, N = q.n.map((x) => Math.round((x / l) * 127)), P = q.p.map((x, i) => x - off[i]), k = P.map((x) => Math.round(x * 5000)).join() + '|' + N.join() + (uv ? '|' + q.u.map((x) => Math.round(x * 4000)).join() : '');
    let j = ids.get(k); if (j === undefined) { ids.set(k, (j = p.length / 3)); p.push(...P); n.push(...N, 0); u.push(...q.u); if (q.u.some((x) => x < 0 || x > 1)) wide = true; } idx.push(j);
  }
  total += tris.length;
  const A = { POSITION: acc('VEC3', new Float32Array(p)), NORMAL: null }, nn = new Int8Array(p.length); for (let i = 0; i < p.length / 3; i++) for (let k = 0; k < 3; k++) nn[i * 3 + k] = n[i * 4 + k];
  A.NORMAL = acc('VEC3', nn, true); if (uv) A.TEXCOORD_0 = wide ? acc('VEC2', new Float32Array(u)) : acc('VEC2', Uint16Array.from(u, (x) => Math.round(x * 65535)), true);
  return { A, idx, n: p.length / 3 };
}
const prim = (role, V, idx) => { const r = doc.createPrimitive().setMaterial(material(role)).setIndices(acc('SCALAR', V.n < 65536 ? new Uint16Array(idx) : new Uint32Array(idx))); for (const [k, a] of Object.entries(V.A)) r.setAttribute(k, a); return r; };
const needUv = (r) => !!texs[r] || r === 'Shatter' || r === 'Plate';
const node = (name, P, off = [0, 0, 0]) => { const m = doc.createMesh(name); for (const [r, l] of Object.entries(P)) if (l.length) { const V = verts(l, off, needUv(r)); m.addPrimitive(prim(r, V, V.idx)); } return doc.createNode(name).setMesh(m); };
const bounds = (l) => { const b = [[1e9, -1e9], [1e9, -1e9], [1e9, -1e9]]; for (const t of l) for (const q of t) for (let i = 0; i < 3; i++) { if (q.p[i] < b[i][0]) b[i][0] = q.p[i]; if (q.p[i] > b[i][1]) b[i][1] = q.p[i]; } return b; };

// целый кузов: всё, кроме передних дверей; те же вершины использует остов «shell», у которого детали сняты
const Y0 = C.com ?? 0.62, whole = doc.createMesh('body'), shell = doc.createMesh('shell'), roles = new Set([...body.keys(), ...Object.entries(parts).filter(([k]) => !/^door_[LR]$/.test(k)).flatMap(([, P]) => Object.keys(P))]);
for (const r of roles) {
  const lamp = r === 'HeadLight' || r === 'TailLight', own = (!lamp && body.get(r)) || [], rest = [...(lamp ? body.get(r) || [] : []), ...Object.entries(parts).filter(([k]) => !/^door_[LR]$/.test(k)).flatMap(([, P]) => P[r] || [])];
  if (!own.length && !rest.length) continue;
  const V = verts([...own, ...rest], [0, Y0, 0], needUv(r)); whole.addPrimitive(prim(r, V, V.idx)); if (own.length) shell.addPrimitive(prim(r, V, V.idx.slice(0, own.length * 3)));
}
root.addChild(doc.createNode('body').setTranslation([0, Y0, 0]).setMesh(whole));
const kit = doc.createNode('kit'); root.addChild(kit); kit.addChild(doc.createNode('shell').setTranslation([0, Y0, 0]).setMesh(shell));
for (const [k, P] of Object.entries(lamps)) kit.addChild(node(k, P));
for (const [k, P] of Object.entries(parts)) {
  const b = bounds(Object.values(P).flat()), R = C.cut?.[k.replace(/^door_[LR]$/, 'door').replace(/^door_R[LR]$/, 'door2')], h = [R].flat()[0]?.hinge, s = /L$/.test(k) ? -1 : 1;
  // петли: двери — по передней кромке, капот — сзади, багажник — спереди, бамперы — сбоку
  const at = /^door/.test(k) ? [s * (h?.[0] ?? Math.max(Math.abs(b[0][0]), Math.abs(b[0][1])) - 0.04), (b[1][0] + b[1][1]) / 2, h?.[1] ?? b[2][0] + 0.02] : k === 'hood' ? [0, b[1][1], b[2][1]] : k === 'trunk' ? [0, h?.[0] ?? b[1][1] - 0.02, h?.[1] ?? b[2][0]] : k === 'screen' ? b.map((x) => (x[0] + x[1]) / 2) : [0.85 * b[0][1], (b[1][0] + b[1][1]) / 2, (b[2][0] + b[2][1]) / 2];
  const dam = k === 'screen' ? { Shatter: dent({ Glass: P.Glass || [] }, k).Shatter } : dent(P, k), pv = doc.createNode('P_' + k).setTranslation(at);
  if (/^door_[LR]$/.test(k)) root.addChild(node(k, P, at).setTranslation(at)); else pv.addChild(node(k + '_ok', P, at));
  pv.addChild(node(k + '_dam', dam, at)); kit.addChild(pv);
}
const W = {};
for (const w of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) {
  const l = [...groups].filter(([k]) => k.startsWith(w + '|')); if (!l.length) { console.log('нет колеса', w); continue; }
  const b = bounds((groups.get(w + '|Tire') || l.flatMap(([, t]) => t))), c = b.map((x) => (x[0] + x[1]) / 2), rad = (b[1][1] - b[1][0]) / 2; W[w] = [c.map((x) => +x.toFixed(3)), +rad.toFixed(3)];
  const n = doc.createNode(w).setTranslation(c), spin = {}, fix = {}; for (const [k, t] of l) { const r = k.split('|')[1]; (r === 'Caliper' ? fix : spin)[r] = t; }
  n.addChild(node(w + '_spin', spin, c)); if (Object.keys(fix).length) n.addChild(node(w + '_cal', fix, c)); root.addChild(n);
}
// номерные знаки: 'F' и 'R' вместо z — приложить к поверхности спереди или сзади, с её же наклоном
const touch = (x, y, s) => { let m = null; for (const l of [...body.values(), ...Object.entries(parts).filter(([k]) => /^(bump|trunk|hood)/.test(k)).flatMap(([, P]) => Object.values(P))]) for (const t of l) { const [a, b, c] = t.map((q) => q.p), D = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(D) < 1e-9) continue; const u = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / D, v = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / D; if (u < 0 || v < 0 || u + v > 1) continue; const z = a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]); if (m === null || z * s > m * s) m = z; } return m; };
for (const q of C.plates || []) if (typeof q[2] === 'string') { const s = q[2] === 'F' ? -1 : 1, [x, y, , w = 0.52, h = 0.112] = q, e = (dy) => { const l = [-0.4, 0, 0.4].map((k) => touch(x + k * w, y + dy, s)).filter((z) => z !== null).map((z) => z * s); return l.length ? Math.max(...l) : null; }, lo = e(-h * 0.45), hi = e(h * 0.45), k = Math.max(-0.5, Math.min(0.5, ((lo ?? hi) - (hi ?? lo)) / h || 0)); q.splice(2, 9, s * (Math.max(e(0) ?? 0, ((lo ?? 0) + (hi ?? 0)) / 2) + 0.007), w, h, Math.asin(k)); }
if (C.plates) { const m = { Plate: [] }; for (const [x, y, z, w = 0.52, h = 0.112, tilt = 0] of C.plates) { const s = z > 0 ? 1 : -1, dz = Math.sin(tilt) * h / 2, q = [[-w / 2, -h / 2, 0, 1], [w / 2, -h / 2, 1, 1], [w / 2, h / 2, 1, 0], [-w / 2, h / 2, 0, 0]].map(([a, b, u, v]) => ({ p: [x + a * s, y + b, z - s * dz * Math.sign(b)], n: [0, 0, s], u: [u, v] })); m.Plate.push([q[0], q[1], q[2]], [q[0], q[2], q[3]]); } root.addChild(node('plate', m)); }
const all = [...groups.values()].flat(), B = bounds(all), rads = Object.values(W).map((x) => x[1]);
const dim = [B[0][1] - B[0][0], B[1][1], B[2][1] - B[2][0]].map((x) => +x.toFixed(3)); if (C.dim) dim.splice(0, 3, ...C.dim);
root.setExtras({ own: id, ...(C.matt ? { matt: C.matt } : {}), dim, radius: +(rads.reduce((a, b) => a + b, 0) / rads.length).toFixed(3), seat: C.seat, back: C.backSeat, engine: C.engine || [0, 0.75, 1.5], cap: C.cap || [0.9, 0.85, -1.6] });
console.log(id, 'границы', B.map((x) => x.map((y) => +y.toFixed(3)).join('…')).join(' '), 'колёса', JSON.stringify(W), 'треугольников', total, 'детали', Object.entries(parts).map(([k, P]) => k + ':' + Object.values(P).flat().length).join(' '));
await new NodeIO().registerExtensions(ALL_EXTENSIONS).write(out, doc);
